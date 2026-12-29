//! Validation for terminal links before handing them to the OS opener.
//!
//! The frontend only decides when a link was activated. The final policy
//! check lives here so printed URLs, OSC 8 targets, and context-menu actions
//! all share the same strict HTTP(S)-only rules.

use tauri::Url;

/// Parse and validate an external link opened from a terminal.
///
/// Only absolute HTTP(S) URLs with a host and without embedded credentials
/// are accepted. Raw whitespace and control characters are rejected before
/// URL parsing can silently reinterpret them.
pub fn validate_external_http_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Link URL cannot be empty".into());
    }
    if trimmed
        .chars()
        .any(|character| character.is_whitespace() || character.is_control())
    {
        return Err("Link URL cannot contain whitespace or control characters".into());
    }
    let Some((scheme, rest)) = trimmed.split_once("://") else {
        return Err("Link URL must start with http:// or https://".into());
    };
    if !(scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https")) {
        return Err("Only http and https links can be opened".into());
    }
    if rest.is_empty() || rest.starts_with('/') {
        return Err("Link URL must include a host".into());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Link URL is not valid".to_string())?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err("Only http and https links can be opened".into()),
    }
    if parsed.host_str().map(str::is_empty).unwrap_or(true) {
        return Err("Link URL must include a host".into());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Link URLs with embedded credentials cannot be opened".into());
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::validate_external_http_url;

    #[test]
    fn accepts_http_and_https_urls_with_host_port_query_and_fragment() {
        for input in [
            "https://example.com",
            "http://example.com/path?q=1#section",
            "HTTPS://Example.COM:8443/a%20b",
            "http://127.0.0.1:8080/health",
            "http://[::1]:8080/",
        ] {
            let parsed = validate_external_http_url(input).expect(input);
            assert!(parsed.scheme() == "http" || parsed.scheme() == "https");
        }
    }

    #[test]
    fn trims_surrounding_whitespace_but_rejects_inner_whitespace() {
        assert_eq!(
            validate_external_http_url("  https://example.com/a  ")
                .expect("surrounding whitespace is ignored")
                .as_str(),
            "https://example.com/a"
        );
        assert!(validate_external_http_url("https://example.com/a b").is_err());
        assert!(validate_external_http_url("https://example.com/\nnext").is_err());
        assert!(validate_external_http_url("").is_err());
        assert!(validate_external_http_url("   ").is_err());
    }

    #[test]
    fn rejects_non_http_schemes_and_local_paths() {
        for input in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hello",
            "mailto:ops@example.com",
            "tel:+123456",
            "ftp://example.com/file",
            "ssh://deploy@example.com",
            "C:\\Windows\\win.ini",
            "\\\\server\\share\\file",
            "/etc/passwd",
            "./relative/path",
        ] {
            assert!(
                validate_external_http_url(input).is_err(),
                "expected reject: {input}"
            );
        }
    }

    #[test]
    fn rejects_missing_hosts_and_embedded_credentials() {
        for input in [
            "http://",
            "https:///path",
            "https://user:password@example.com/path",
            "http://user@example.com",
            "https://:password@example.com",
            "not a url",
        ] {
            assert!(
                validate_external_http_url(input).is_err(),
                "expected reject: {input}"
            );
        }
    }
}
