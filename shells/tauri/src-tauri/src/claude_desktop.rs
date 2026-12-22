//! Connecting Claude Desktop to Hew: the assistant panel's "Connect Claude
//! Desktop" button.
//!
//! Claude Desktop runs MCP servers it finds in its
//! `claude_desktop_config.json` (`mcpServers`). Hew ships `hew-cli` beside
//! the app binary, and `hew-cli mcp --live --launch` drives the Hew the
//! person has open (starting it if needed; API_GUIDE.md "Connect an AI agent
//! over MCP"). The button writes that one entry, named `hew`, so a person
//! with a Claude subscription drives Hew from Claude Desktop without an API
//! key.
//!
//! The file is the person's: every other key in it is kept as it was, a
//! file that does not parse is never overwritten (the status says so before
//! the button is offered), the original is copied to
//! `claude_desktop_config.json.hew-backup` before the first change, and the
//! new bytes replace the old in one rename.

use std::path::{Path, PathBuf};

use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::Manager;

/// The entry's name under `mcpServers`.
const ENTRY: &str = "hew";
const CONFIG_FILE: &str = "claude_desktop_config.json";
const BACKUP_SUFFIX: &str = ".hew-backup";

/// What the panel needs to offer the button, or say why it cannot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeDesktopStatus {
    /// Claude Desktop's settings folder exists (it was installed and run).
    pub installed: bool,
    /// `hew-cli` is beside this app (a packaged build, or a dev build with
    /// its sidecar).
    pub cli: bool,
    /// The settings file is absent or parses as a JSON object.
    pub config_readable: bool,
    /// The file holds a `hew` entry pointing at this app's `hew-cli`.
    pub connected: bool,
}

/// What a command rejects with, as `{"error": "<code>"}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "error", rename_all = "snake_case")]
pub enum ClaudeDesktopError {
    NotInstalled,
    NoCli,
    ConfigUnreadable,
    WriteFailed,
}

/// The `hew` entry for `cli`.
fn entry(cli: &str) -> Value {
    json!({
        "type": "stdio",
        "command": cli,
        "args": ["mcp", "--live", "--launch"],
    })
}

/// `text` as the config object, `None` when it is not a JSON object. An
/// empty or blank file counts as an empty object.
fn parse(text: &str) -> Option<Map<String, Value>> {
    if text.trim().is_empty() {
        return Some(Map::new());
    }
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Object(m)) => Some(m),
        _ => None,
    }
}

/// Whether `config` holds a `hew` entry running `cli`.
fn has_entry(config: &Map<String, Value>, cli: &str) -> bool {
    config
        .get("mcpServers")
        .and_then(|s| s.get(ENTRY))
        .and_then(|e| e.get("command"))
        .and_then(Value::as_str)
        == Some(cli)
}

/// `text` with the `hew` entry set to `cli`, every other key kept.
fn with_entry(text: &str, cli: &str) -> Option<String> {
    let mut config = parse(text)?;
    let servers = config
        .entry("mcpServers")
        .or_insert_with(|| Value::Object(Map::new()));
    if !servers.is_object() {
        *servers = Value::Object(Map::new());
    }
    servers
        .as_object_mut()
        .expect("made an object above")
        .insert(ENTRY.to_string(), entry(cli));
    serde_json::to_string_pretty(&Value::Object(config))
        .ok()
        .map(|s| s + "\n")
}

/// `text` without the `hew` entry, every other key kept.
fn without_entry(text: &str) -> Option<String> {
    let mut config = parse(text)?;
    if let Some(servers) = config.get_mut("mcpServers").and_then(Value::as_object_mut) {
        servers.remove(ENTRY);
    }
    serde_json::to_string_pretty(&Value::Object(config))
        .ok()
        .map(|s| s + "\n")
}

/// Claude Desktop's settings folder: `~/Library/Application Support/Claude`
/// on macOS, `%APPDATA%\Claude` on Windows, `~/.config/Claude` on Linux.
fn claude_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().config_dir().ok().map(|d| d.join("Claude"))
}

/// The `hew-cli` beside this app's binary, when it is there.
pub(crate) fn cli_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let name = if cfg!(windows) {
        "hew-cli.exe"
    } else {
        "hew-cli"
    };
    let cli = exe.parent()?.join(name);
    cli.is_file().then_some(cli)
}

fn status_at(dir: Option<&Path>, cli: Option<&Path>) -> ClaudeDesktopStatus {
    let installed = dir.is_some_and(Path::is_dir);
    let text = dir
        .map(|d| d.join(CONFIG_FILE))
        .and_then(|f| std::fs::read_to_string(f).ok())
        .unwrap_or_default();
    let config = parse(&text);
    let cli_str = cli.map(|c| c.to_string_lossy().into_owned());
    ClaudeDesktopStatus {
        installed,
        cli: cli.is_some(),
        config_readable: config.is_some(),
        connected: match (&config, &cli_str) {
            (Some(c), Some(cli)) => has_entry(c, cli),
            _ => false,
        },
    }
}

/// Write `bytes` over `file` in one rename, after copying the original to
/// its backup once.
fn replace_file(file: &Path, bytes: &str) -> Result<(), ClaudeDesktopError> {
    if file.is_file() {
        let backup = file.with_file_name(format!("{CONFIG_FILE}{BACKUP_SUFFIX}"));
        if !backup.exists() {
            std::fs::copy(file, &backup).map_err(|_| ClaudeDesktopError::WriteFailed)?;
        }
    }
    let tmp = file.with_file_name(format!("{CONFIG_FILE}.hew-tmp"));
    std::fs::write(&tmp, bytes).map_err(|_| ClaudeDesktopError::WriteFailed)?;
    std::fs::rename(&tmp, file).map_err(|_| {
        let _ = std::fs::remove_file(&tmp);
        ClaudeDesktopError::WriteFailed
    })
}

fn connect_at(dir: &Path, cli: &Path) -> Result<ClaudeDesktopStatus, ClaudeDesktopError> {
    if !dir.is_dir() {
        return Err(ClaudeDesktopError::NotInstalled);
    }
    let file = dir.join(CONFIG_FILE);
    let text = match std::fs::read_to_string(&file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(_) => return Err(ClaudeDesktopError::ConfigUnreadable),
    };
    let next =
        with_entry(&text, &cli.to_string_lossy()).ok_or(ClaudeDesktopError::ConfigUnreadable)?;
    replace_file(&file, &next)?;
    Ok(status_at(Some(dir), Some(cli)))
}

fn disconnect_at(
    dir: &Path,
    cli: Option<&Path>,
) -> Result<ClaudeDesktopStatus, ClaudeDesktopError> {
    let file = dir.join(CONFIG_FILE);
    let Ok(text) = std::fs::read_to_string(&file) else {
        // No file: nothing to take out.
        return Ok(status_at(Some(dir), cli));
    };
    let next = without_entry(&text).ok_or(ClaudeDesktopError::ConfigUnreadable)?;
    replace_file(&file, &next)?;
    Ok(status_at(Some(dir), cli))
}

/// Whether Claude Desktop is there, `hew-cli` is beside the app, the
/// settings file can be read, and Hew is already in it.
#[tauri::command]
pub fn claude_desktop_status(app: tauri::AppHandle) -> ClaudeDesktopStatus {
    status_at(claude_dir(&app).as_deref(), cli_path().as_deref())
}

/// Add (or point at this app) the `hew` entry in Claude Desktop's settings.
#[tauri::command]
pub fn claude_desktop_connect(
    app: tauri::AppHandle,
) -> Result<ClaudeDesktopStatus, ClaudeDesktopError> {
    let dir = claude_dir(&app).ok_or(ClaudeDesktopError::NotInstalled)?;
    let cli = cli_path().ok_or(ClaudeDesktopError::NoCli)?;
    connect_at(&dir, &cli)
}

/// Take the `hew` entry out of Claude Desktop's settings.
#[tauri::command]
pub fn claude_desktop_disconnect(
    app: tauri::AppHandle,
) -> Result<ClaudeDesktopStatus, ClaudeDesktopError> {
    let dir = claude_dir(&app).ok_or(ClaudeDesktopError::NotInstalled)?;
    disconnect_at(&dir, cli_path().as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    const CLI: &str = "/Applications/Hew.app/Contents/MacOS/hew-cli";

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("hew-claude-desktop-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fake_cli(dir: &Path) -> PathBuf {
        let cli = dir.join("hew-cli");
        std::fs::write(&cli, b"").unwrap();
        cli
    }

    #[test]
    fn adds_the_entry_and_keeps_everything_else() {
        let before = r#"{"globalShortcut":"Ctrl+Space","mcpServers":{"files":{"command":"npx","args":["fs"]}}}"#;
        let after: Value = serde_json::from_str(&with_entry(before, CLI).unwrap()).unwrap();
        assert_eq!(after["globalShortcut"], "Ctrl+Space");
        assert_eq!(after["mcpServers"]["files"]["command"], "npx");
        assert_eq!(after["mcpServers"]["hew"]["command"], CLI);
        assert_eq!(
            after["mcpServers"]["hew"]["args"],
            json!(["mcp", "--live", "--launch"])
        );
        assert!(has_entry(after.as_object().unwrap(), CLI));
    }

    #[test]
    fn an_empty_or_missing_file_gets_just_the_entry() {
        for text in ["", "  \n", "{}"] {
            let after: Value = serde_json::from_str(&with_entry(text, CLI).unwrap()).unwrap();
            assert_eq!(after, json!({"mcpServers": {"hew": entry(CLI)}}));
        }
    }

    #[test]
    fn a_file_that_does_not_parse_is_never_rewritten() {
        assert_eq!(with_entry("{ not json", CLI), None);
        assert_eq!(with_entry("[1, 2]", CLI), None);
        assert_eq!(without_entry("{ not json"), None);
    }

    #[test]
    fn removing_takes_out_only_hew() {
        let before = with_entry(r#"{"mcpServers":{"files":{"command":"npx"}}}"#, CLI).unwrap();
        let after: Value = serde_json::from_str(&without_entry(&before).unwrap()).unwrap();
        assert_eq!(after, json!({"mcpServers": {"files": {"command": "npx"}}}));
    }

    #[test]
    fn an_entry_for_another_hew_is_not_this_one() {
        let text = with_entry("", "/somewhere/else/hew-cli").unwrap();
        assert!(!has_entry(&parse(&text).unwrap(), CLI));
    }

    #[test]
    fn connect_writes_a_backup_once_and_reports_connected() {
        let dir = temp_dir("connect");
        let cli = fake_cli(&dir);
        let file = dir.join(CONFIG_FILE);
        std::fs::write(&file, r#"{"theme":"dark"}"#).unwrap();

        let before = status_at(Some(&dir), Some(&cli));
        assert!(before.installed && before.cli && before.config_readable && !before.connected);

        let after = connect_at(&dir, &cli).unwrap();
        assert!(after.connected);
        let backup = dir.join(format!("{CONFIG_FILE}{BACKUP_SUFFIX}"));
        assert_eq!(
            std::fs::read_to_string(&backup).unwrap(),
            r#"{"theme":"dark"}"#
        );
        let written: Value =
            serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(written["theme"], "dark");

        // A second connect leaves the first backup as it was.
        connect_at(&dir, &cli).unwrap();
        assert_eq!(
            std::fs::read_to_string(&backup).unwrap(),
            r#"{"theme":"dark"}"#
        );

        let gone = disconnect_at(&dir, Some(&cli)).unwrap();
        assert!(!gone.connected);
        let written: Value =
            serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(written, json!({"theme": "dark", "mcpServers": {}}));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn status_says_why_the_button_cannot_be_offered() {
        let dir = temp_dir("status");
        let missing = dir.join("no-claude");
        let s = status_at(Some(&missing), None);
        assert!(!s.installed && !s.cli && s.config_readable && !s.connected);

        std::fs::write(dir.join(CONFIG_FILE), "{ broken").unwrap();
        let s = status_at(Some(&dir), None);
        assert!(s.installed && !s.config_readable);
        let cli = fake_cli(&dir);
        assert_eq!(
            connect_at(&dir, &cli),
            Err(ClaudeDesktopError::ConfigUnreadable)
        );
        assert_eq!(
            std::fs::read_to_string(dir.join(CONFIG_FILE)).unwrap(),
            "{ broken"
        );
        assert_eq!(
            connect_at(&missing, &cli),
            Err(ClaudeDesktopError::NotInstalled)
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
