/* =============================================================================
   THE NEW-VERSION CHECK (the "update-check" feature)
   -----------------------------------------------------------------------------
   Moved from Swiss RB Knife (plan step 4.9). Asks GitHub's Releases API for
   an app's newest release and hands back its tag and page, with the running
   version, so the front end (src/update-check.ts) can decide whether to say
   anything.

   Behind a Cargo feature, off by default, because it is the only piece that
   reaches the network and the only one that needs an HTTP library: an app
   that never checks doesn't build one. Turn it on with
   `features = ["update-check"]` on the rblibrary dependency.

   Deliberately narrow: unauthenticated, read-only, one fixed host, and asked
   from Rust so the app's locked-down CSP (connect-src 'self' ipc:) still
   holds. It fails soft: any network or parse error, including GitHub's 404
   when there's no release yet, comes back as Err, which the front end treats
   as "nothing to say". Short timeouts; it's blocking, and Tauri runs commands
   on a thread pool, so the window never waits on it.

   The app keeps a one-line Tauri command that calls latest_release() with
   its repo, and serializes the result as it is (the field names are the
   ones the front end reads).
   ========================================================================== */

use std::time::Duration;

/// Who to ask, and who is asking.
pub struct UpdateCheckConfig<'a> {
    /// The repo, "owner/name".
    pub repo: &'a str,
    /// Sent as the User-Agent (GitHub refuses requests without one). The
    /// app and its version, nothing about the user:
    /// `concat!("SwissRBKnife/", env!("CARGO_PKG_VERSION"), " (+update-check)")`.
    pub user_agent: &'a str,
    /// The running version, e.g. `env!("CARGO_PKG_VERSION")`.
    pub current_version: &'a str,
}

/// The part of a release the front end needs.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct UpdateInfo {
    /// The running version, e.g. "0.9.0" (no leading v).
    pub current: String,
    /// The newest release's tag exactly as published, e.g. "v0.9.1".
    pub latest: String,
    /// The release's page, opened in the browser.
    pub html_url: String,
}

/// How long each part of the request may take.
pub const TIMEOUT: Duration = Duration::from_secs(8);

/// The address asked: the repo's latest release.
pub fn release_url(repo: &str) -> String {
    format!("https://api.github.com/repos/{repo}/releases/latest")
}

/// Reads GitHub's reply. A reply with no tag is an error; one with no page
/// gives an empty page.
pub fn parse_release(body: &str, current_version: &str) -> Result<UpdateInfo, String> {
    let json: serde_json::Value = serde_json::from_str(body).map_err(|e| e.to_string())?;
    let latest = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "release payload missing tag_name".to_string())?
        .to_string();
    let html_url = json.get("html_url").and_then(|v| v.as_str()).unwrap_or("").to_string();
    Ok(UpdateInfo { current: current_version.to_string(), latest, html_url })
}

/// Asks GitHub for the newest release. A reply that isn't 2xx is an Err.
pub fn latest_release(config: &UpdateCheckConfig) -> Result<UpdateInfo, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_connect(Some(TIMEOUT))
        .timeout_recv_response(Some(TIMEOUT))
        .timeout_recv_body(Some(TIMEOUT))
        .build()
        .into();
    let body = agent
        .get(&release_url(config.repo))
        .header("User-Agent", config.user_agent)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .call()
        .map_err(|e| e.to_string())?
        .into_body()
        .read_to_string()
        .map_err(|e| e.to_string())?;
    parse_release(&body, config.current_version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_for_the_latest_release_of_the_repo() {
        assert_eq!(
            release_url("RailbladeOfficial/Swiss-RB-Knife"),
            "https://api.github.com/repos/RailbladeOfficial/Swiss-RB-Knife/releases/latest"
        );
    }

    #[test]
    fn reads_the_tag_and_page_and_keeps_the_running_version() {
        let info = parse_release(
            r#"{"tag_name":"v0.9.1","html_url":"https://github.com/o/r/releases/tag/v0.9.1","name":"x"}"#,
            "0.9.0",
        )
        .unwrap();
        assert_eq!(
            info,
            UpdateInfo {
                current: "0.9.0".into(),
                latest: "v0.9.1".into(),
                html_url: "https://github.com/o/r/releases/tag/v0.9.1".into(),
            }
        );
    }

    #[test]
    fn a_reply_without_a_tag_is_an_error() {
        assert!(parse_release(r#"{"message":"Not Found"}"#, "0.9.0").is_err());
    }

    #[test]
    fn a_reply_without_a_page_gives_an_empty_page() {
        assert_eq!(parse_release(r#"{"tag_name":"v1.0.0"}"#, "0.9.0").unwrap().html_url, "");
    }

    #[test]
    fn a_reply_that_is_not_json_is_an_error() {
        assert!(parse_release("<html>rate limited</html>", "0.9.0").is_err());
    }

    #[test]
    fn serializes_with_the_field_names_the_front_end_reads() {
        let info = UpdateInfo { current: "0.9.0".into(), latest: "v0.9.1".into(), html_url: "u".into() };
        assert_eq!(
            serde_json::to_string(&info).unwrap(),
            r#"{"current":"0.9.0","latest":"v0.9.1","html_url":"u"}"#
        );
    }
}
