//! Opening a SketchUp file too large for the app's kernel.
//!
//! The kernel in the webview addresses at most 4 GB, and reading a `.skp`
//! takes about six times the file's size there. `hew-cli`, which ships
//! beside the app, is a native program without that limit: it turns the
//! `.skp` into a `.hew`, which needs a fraction of it, and the app opens
//! that. The SketchUp file is only read.

use std::path::{Path, PathBuf};
use std::process::Command;

/// The size from which a `.skp` goes through `hew-cli`. Below it the app
/// opens the file itself, which binds it to the document, so Save writes
/// the `.skp` back.
const LARGE_SKP_BYTES: u64 = 350 * 1024 * 1024;

fn is_skp(path: &Path) -> bool {
    path.extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("skp"))
}

/// Whether opening `path` should go through [`convert_skp`]: a `.skp` of at
/// least `limit` bytes.
fn is_large(path: &Path, limit: u64) -> bool {
    is_skp(path) && std::fs::metadata(path).is_ok_and(|m| m.len() >= limit)
}

/// The arguments that make `hew-cli` save `from` as the `.hew` `to`.
fn arguments(from: &Path, to: &Path) -> Vec<std::ffi::OsString> {
    let params = serde_json::json!({ "path": to.to_string_lossy() }).to_string();
    vec![
        "dispatch".into(),
        "hew.doc.save".into(),
        params.into(),
        "--file".into(),
        from.into(),
    ]
}

/// Runs `cli` on `from` and returns the `.hew` it wrote, by way of a file
/// in `dir` that is gone again afterwards, whatever happens.
fn convert_with(cli: &Path, from: &Path, dir: &Path) -> Result<Vec<u8>, String> {
    struct Gone(PathBuf);
    impl Drop for Gone {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("convert_skp: {e}"))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let out = Gone(dir.join(format!("converted-{}-{stamp}.hew", std::process::id())));
    let mut command = Command::new(cli);
    command.args(arguments(from, &out.0));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let run = command
        .output()
        .map_err(|e| format!("convert_skp: hew-cli did not start: {e}"))?;
    if !run.status.success() {
        let said = String::from_utf8_lossy(&run.stderr);
        let line = said.lines().rev().find(|l| !l.trim().is_empty());
        return Err(format!(
            "convert_skp: {}",
            line.unwrap_or("hew-cli could not read the file")
        ));
    }
    std::fs::read(&out.0).map_err(|e| format!("convert_skp: {e}"))
}

/// Whether the app should open `path` through [`convert_skp`]. False where
/// `hew-cli` is not beside the app, so the app then tries the file itself.
#[tauri::command]
pub fn skp_needs_convert(app: tauri::AppHandle, path: String) -> bool {
    let path = Path::new(&path);
    crate::read_allowed(&app, path)
        && is_large(path, LARGE_SKP_BYTES)
        && crate::claude_desktop::cli_path().is_some()
}

/// The `.hew` bytes of the SketchUp file `path`, which the person has opened
/// (the same approval `read_file` asks for).
#[tauri::command]
pub async fn convert_skp(
    app: tauri::AppHandle,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;
    let from = PathBuf::from(path);
    if !crate::read_allowed(&app, &from) || !is_skp(&from) {
        return Err(format!(
            "convert_skp: {from:?} is not a user-approved SketchUp file"
        ));
    }
    let cli = crate::claude_desktop::cli_path().ok_or("convert_skp: hew-cli is not installed")?;
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("convert_skp: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || convert_with(&cli, &from, &dir))
        .await
        .map_err(|e| format!("convert_skp: {e}"))?
        .map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hefty-convert-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn only_a_large_skp_is_converted() {
        let dir = scratch("large");
        let (skp, hew) = (dir.join("a.SKP"), dir.join("a.hew"));
        std::fs::write(&skp, [0; 64]).unwrap();
        std::fs::write(&hew, [0; 64]).unwrap();
        assert!(is_large(&skp, 64));
        assert!(!is_large(&skp, 65));
        assert!(!is_large(&hew, 1));
        assert!(!is_large(&dir.join("gone.skp"), 0));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_arguments_carry_any_path_whole() {
        let args = arguments(Path::new("/a b/it's \"x\".skp"), Path::new("/t/ö.hew"));
        assert_eq!(args[..2], ["dispatch", "hew.doc.save"]);
        let params: serde_json::Value = serde_json::from_str(args[2].to_str().unwrap()).unwrap();
        assert_eq!(params, serde_json::json!({ "path": "/t/ö.hew" }));
        assert_eq!(args[3..], ["--file", "/a b/it's \"x\".skp"]);
    }

    /// A stand-in for `hew-cli`: a shell script given the same arguments.
    #[cfg(unix)]
    fn script(dir: &Path, body: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let cli = dir.join("cli");
        std::fs::write(&cli, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o755)).unwrap();
        cli
    }

    #[cfg(unix)]
    #[test]
    fn a_conversion_returns_the_file_and_leaves_nothing_behind() {
        let dir = scratch("ok");
        let cache = dir.join("cache");
        let from = dir.join("m.skp");
        std::fs::write(&from, "skp").unwrap();
        let cli = script(
            &dir,
            r#"out=$(printf '%s' "$3" | sed 's/.*"path":"\([^"]*\)".*/\1/'); { printf 'hew:'; cat "$5"; } > "$out""#,
        );
        assert_eq!(convert_with(&cli, &from, &cache).unwrap(), b"hew:skp");
        assert_eq!(std::fs::read_dir(&cache).unwrap().count(), 0);
        assert_eq!(std::fs::read(&from).unwrap(), b"skp");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_refusal_says_why() {
        let dir = scratch("no");
        let cli = script(&dir, "echo 'SKP: not a SketchUp file' >&2; exit 2");
        let err = convert_with(&cli, Path::new("x.skp"), &dir.join("cache")).unwrap_err();
        assert_eq!(err, "convert_skp: SKP: not a SketchUp file");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
