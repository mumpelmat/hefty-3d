//! The desktop half of the in-app assistant: the one way the webview
//! reaches a model provider, with the API key held here.
//!
//! The webview has no network of its own (see `remote_fetch.rs`). The
//! assistant panel hands its key to [`assistant_set_key`] once; it is kept
//! in this process's memory for the session and never handed back. Every
//! request then goes through [`assistant_fetch`], which:
//!
//! - sends only to the provider's fixed `https` origin (no URL from the
//!   webview), and only to a `/v1/` path;
//! - passes on only the few request headers the provider's API needs, and
//!   sets the key header itself, so a header the webview sends can never
//!   carry or replace it;
//! - hands back only the status, a few response headers and the body.
//!
//! Nothing in this module logs the key, a header value or a body.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;

/// The keys the user gave this session, by provider id.
#[derive(Default)]
pub struct AssistantKeys(Mutex<HashMap<String, String>>);

impl AssistantKeys {
    fn set(&self, provider: &str, key: &str) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(provider.to_string(), key.to_string());
    }

    fn forget(&self, provider: &str) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(provider);
    }

    fn get(&self, provider: &str) -> Option<String> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(provider)
            .cloned()
    }
}

/// What a command rejects with, as `{"error": "<code>"}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "error", rename_all = "snake_case")]
pub enum AssistantError {
    UnknownProvider,
    NoKey,
    BadKey,
    BadRequest,
    Timeout,
    TooLarge,
    Network,
}

/// One provider's fixed origin and the header its key rides in.
struct Provider {
    origin: &'static str,
    key_header: &'static str,
}

fn provider(id: &str) -> Option<Provider> {
    match id {
        "anthropic" => Some(Provider {
            origin: "https://api.anthropic.com",
            key_header: "x-api-key",
        }),
        _ => None,
    }
}

/// A path the provider's API serves: `/v1/…`, plain characters only, no
/// way out of the origin.
fn path_allowed(path: &str) -> bool {
    path.starts_with("/v1/")
        && !path.contains("..")
        && !path.contains("//")
        && path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/-_.?=&%".contains(&b))
}

/// The request headers passed on: what the provider's API reads to
/// understand the request. The key header, cookies, and any header naming
/// another host never pass.
const PASSED_REQUEST_HEADERS: [&str; 4] = [
    "content-type",
    "accept",
    "anthropic-version",
    "anthropic-beta",
];

fn passed_headers(headers: &[(String, String)]) -> Vec<(String, String)> {
    headers
        .iter()
        .filter(|(name, _)| PASSED_REQUEST_HEADERS.contains(&name.to_ascii_lowercase().as_str()))
        .map(|(name, value)| (name.to_ascii_lowercase(), value.clone()))
        .collect()
}

/// The response headers handed back: what the client needs to read the
/// body, retry, and report a request id.
const RETURNED_RESPONSE_HEADERS: [&str; 4] = [
    "content-type",
    "request-id",
    "retry-after",
    "x-should-retry",
];

/// A key as the providers issue them: printable ASCII, no whitespace.
fn key_plausible(key: &str) -> bool {
    !key.is_empty() && key.len() <= 512 && key.bytes().all(|b| b.is_ascii_graphic())
}

const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
/// A long answer with tools can take minutes.
const TOTAL_TIMEOUT: Duration = Duration::from_secs(600);
/// A reply larger than this is refused (a model reply is far smaller).
const MAX_RESPONSE_BYTES: usize = 32 * 1024 * 1024;

/// What [`assistant_fetch`] hands back.
#[derive(Debug, Serialize)]
pub struct AssistantResponse {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

/// Keep `key` for `provider` for this session.
#[tauri::command]
pub fn assistant_set_key(
    state: tauri::State<'_, AssistantKeys>,
    provider: String,
    key: String,
) -> Result<(), AssistantError> {
    if self::provider(&provider).is_none() {
        return Err(AssistantError::UnknownProvider);
    }
    let key = key.trim();
    if !key_plausible(key) {
        return Err(AssistantError::BadKey);
    }
    state.set(&provider, key);
    Ok(())
}

/// Drop the key kept for `provider`.
#[tauri::command]
pub fn assistant_forget_key(state: tauri::State<'_, AssistantKeys>, provider: String) {
    state.forget(&provider);
}

/// Whether a key is kept for `provider`.
#[tauri::command]
pub fn assistant_has_key(state: tauri::State<'_, AssistantKeys>, provider: String) -> bool {
    state.get(&provider).is_some()
}

/// Send one request to `provider` with its kept key (see the module doc).
#[tauri::command]
pub async fn assistant_fetch(
    state: tauri::State<'_, AssistantKeys>,
    provider: String,
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: Option<String>,
) -> Result<AssistantResponse, AssistantError> {
    let target = self::provider(&provider).ok_or(AssistantError::UnknownProvider)?;
    let key = state.get(&provider).ok_or(AssistantError::NoKey)?;
    if !path_allowed(&path) {
        return Err(AssistantError::BadRequest);
    }
    let method = match method.to_ascii_uppercase().as_str() {
        "GET" => reqwest::Method::GET,
        "POST" => reqwest::Method::POST,
        _ => return Err(AssistantError::BadRequest),
    };

    // Same idempotent provider install as report_client.rs.
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
    let client = reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(TOTAL_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(format!("Hew/{}", crate::version::VERSION))
        .build()
        .map_err(|_| AssistantError::Network)?;

    let mut request = client.request(method, format!("{}{}", target.origin, path));
    for (name, value) in passed_headers(&headers) {
        request = request.header(name, value);
    }
    request = request.header(target.key_header, key);
    if let Some(body) = body {
        request = request.body(body);
    }

    let response = request.send().await.map_err(|e| {
        if e.is_timeout() {
            AssistantError::Timeout
        } else {
            AssistantError::Network
        }
    })?;
    let status = response.status().as_u16();
    let returned = response
        .headers()
        .iter()
        .filter(|(name, _)| RETURNED_RESPONSE_HEADERS.contains(&name.as_str()))
        .filter_map(|(name, value)| Some((name.to_string(), value.to_str().ok()?.to_string())))
        .collect();
    if response
        .content_length()
        .is_some_and(|n| n > MAX_RESPONSE_BYTES as u64)
    {
        return Err(AssistantError::TooLarge);
    }
    let bytes = response.bytes().await.map_err(|e| {
        if e.is_timeout() {
            AssistantError::Timeout
        } else {
            AssistantError::Network
        }
    })?;
    if bytes.len() > MAX_RESPONSE_BYTES {
        return Err(AssistantError::TooLarge);
    }
    Ok(AssistantResponse {
        status,
        headers: returned,
        body: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_known_provider_has_an_origin() {
        assert_eq!(
            provider("anthropic").map(|p| p.origin),
            Some("https://api.anthropic.com")
        );
        assert!(provider("openai").is_none());
        assert!(provider("").is_none());
    }

    #[test]
    fn paths_stay_on_the_providers_api() {
        assert!(path_allowed("/v1/messages"));
        assert!(path_allowed("/v1/models?limit=100&after_id=claude-x"));
        assert!(path_allowed("/v1/messages?beta=true"));
        assert!(!path_allowed("/v2/messages"));
        assert!(!path_allowed("/v1/../admin"));
        assert!(!path_allowed("//evil.example/v1/messages"));
        assert!(!path_allowed("/v1//evil.example"));
        assert!(!path_allowed("/v1/messages#x"));
        assert!(!path_allowed("/v1/messages@evil.example"));
        assert!(!path_allowed("https://evil.example/v1/messages"));
    }

    #[test]
    fn the_key_header_never_passes_from_the_webview() {
        let sent = vec![
            ("Content-Type".to_string(), "application/json".to_string()),
            ("anthropic-version".to_string(), "2023-06-01".to_string()),
            (
                "anthropic-beta".to_string(),
                "server-side-fallback-2026-07-01".to_string(),
            ),
            ("X-Api-Key".to_string(), "sk-from-the-webview".to_string()),
            ("authorization".to_string(), "Bearer x".to_string()),
            ("cookie".to_string(), "a=b".to_string()),
            (
                "anthropic-dangerous-direct-browser-access".to_string(),
                "true".to_string(),
            ),
            ("x-stainless-os".to_string(), "MacOS".to_string()),
        ];
        let passed = passed_headers(&sent);
        assert_eq!(
            passed,
            vec![
                ("content-type".to_string(), "application/json".to_string()),
                ("anthropic-version".to_string(), "2023-06-01".to_string()),
                (
                    "anthropic-beta".to_string(),
                    "server-side-fallback-2026-07-01".to_string()
                ),
            ]
        );
    }

    #[test]
    fn keys_are_kept_per_provider_and_forgotten() {
        let keys = AssistantKeys::default();
        assert_eq!(keys.get("anthropic"), None);
        keys.set("anthropic", "sk-ant-1");
        assert_eq!(keys.get("anthropic").as_deref(), Some("sk-ant-1"));
        keys.set("anthropic", "sk-ant-2");
        assert_eq!(keys.get("anthropic").as_deref(), Some("sk-ant-2"));
        keys.forget("anthropic");
        assert_eq!(keys.get("anthropic"), None);
    }

    #[test]
    fn a_key_with_whitespace_or_control_characters_is_refused() {
        assert!(key_plausible("sk-ant-api03-abc_DEF-123"));
        assert!(!key_plausible(""));
        assert!(!key_plausible("sk ant"));
        assert!(!key_plausible("sk-ant\n"));
        assert!(!key_plausible(&"a".repeat(513)));
    }

    #[test]
    fn errors_serialize_as_codes() {
        assert_eq!(
            serde_json::to_string(&AssistantError::NoKey).unwrap(),
            r#"{"error":"no_key"}"#
        );
        assert_eq!(
            serde_json::to_string(&AssistantError::UnknownProvider).unwrap(),
            r#"{"error":"unknown_provider"}"#
        );
    }

    /// Nothing here may log: a key, a header value or a body could end up
    /// in a Report Bug bundle.
    #[test]
    fn this_module_never_logs() {
        let source = include_str!("assistant.rs");
        let code = source.split("#[cfg(test)]").next().unwrap();
        for mac in ["println!", "eprintln!", "log::", "tracing::", "dbg!"] {
            assert!(!code.contains(mac), "assistant.rs must not use {mac}");
        }
    }
}
