//! Streaming SHA-256 checksums for local and remote files.
//!
//! Files are read in bounded chunks so checksums never buffer a whole file in
//! memory. Verification input is normalized here so the UI only renders the
//! result.

use russh_sftp::client::SftpSession;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tokio::io::AsyncReadExt;

pub const CHECKSUM_ALGORITHM: &str = "SHA-256";
const CHECKSUM_CHUNK_BYTES: usize = 64 * 1024;
const SHA256_HEX_LENGTH: usize = 64;
const HEX_DIGITS: &[u8; 16] = b"0123456789abcdef";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChecksumResult {
    pub algorithm: String,
    pub digest: String,
    pub size: u64,
    pub path: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChecksumVerification {
    pub valid_format: bool,
    pub normalized_expected: Option<String>,
    pub matches: bool,
}

fn hex_lower(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        output.push(HEX_DIGITS[(byte >> 4) as usize] as char);
        output.push(HEX_DIGITS[(byte & 0x0f) as usize] as char);
    }
    output
}

/// Compute the SHA-256 digest of a regular local file, streaming in 64 KiB
/// chunks.
pub async fn checksum_local(path: &str) -> Result<ChecksumResult, String> {
    if path.trim().is_empty() {
        return Err("Local file path cannot be empty".into());
    }
    let metadata = tokio::fs::metadata(path)
        .await
        .map_err(|error| format!("Failed to inspect local file {path}: {error}"))?;
    if metadata.is_dir() {
        return Err(format!("Cannot checksum a folder: {path}"));
    }
    if !metadata.is_file() {
        return Err(format!("Checksum requires a regular file: {path}"));
    }

    let mut file = tokio::fs::File::open(path)
        .await
        .map_err(|error| format!("Failed to open local file {path}: {error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; CHECKSUM_CHUNK_BYTES];
    let mut size = 0_u64;
    loop {
        let count = file
            .read(&mut buffer)
            .await
            .map_err(|error| format!("Failed to read local file {path}: {error}"))?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
        size += count as u64;
    }

    Ok(ChecksumResult {
        algorithm: CHECKSUM_ALGORITHM.to_string(),
        digest: hex_lower(&hasher.finalize()),
        size,
        path: path.to_string(),
    })
}

/// Compute the SHA-256 digest of a remote SFTP file without downloading it
/// into a local temporary file.
pub async fn checksum_remote(
    sftp: &SftpSession,
    remote_path: &str,
) -> Result<ChecksumResult, String> {
    let path = remote_path.trim();
    if path.is_empty() {
        return Err("Remote file path cannot be empty".into());
    }
    let metadata = sftp
        .metadata(path)
        .await
        .map_err(|error| format!("Failed to inspect remote file {path}: {error:?}"))?;
    if metadata.is_dir() {
        return Err(format!("Cannot checksum a folder: {path}"));
    }

    let mut file = sftp
        .open(path)
        .await
        .map_err(|error| format!("Failed to open remote file {path}: {error:?}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0_u8; CHECKSUM_CHUNK_BYTES];
    let mut size = 0_u64;
    loop {
        let count = file
            .read(&mut buffer)
            .await
            .map_err(|error| format!("Failed to read remote file {path}: {error:?}"))?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
        size += count as u64;
    }

    Ok(ChecksumResult {
        algorithm: CHECKSUM_ALGORITHM.to_string(),
        digest: hex_lower(&hasher.finalize()),
        size,
        path: path.to_string(),
    })
}

/// Normalize an expected SHA-256 input and compare it with a computed digest.
/// Accepts surrounding whitespace, an optional `sha256:`/`sha-256:` prefix,
/// and spaces or hyphens between hex groups.
pub fn verify_checksum(expected: &str, actual: &str) -> ChecksumVerification {
    let mut trimmed = expected.trim();
    for prefix in ["sha256:", "sha-256:"] {
        if trimmed.len() >= prefix.len() && trimmed[..prefix.len()].eq_ignore_ascii_case(prefix) {
            trimmed = &trimmed[prefix.len()..];
            break;
        }
    }
    let normalized: String = trimmed
        .chars()
        .filter(|character| !character.is_whitespace() && *character != '-')
        .map(|character| character.to_ascii_lowercase())
        .collect();
    let valid_format = normalized.len() == SHA256_HEX_LENGTH
        && normalized.bytes().all(|byte| byte.is_ascii_hexdigit());
    if !valid_format {
        return ChecksumVerification {
            valid_format: false,
            normalized_expected: None,
            matches: false,
        };
    }
    let actual_normalized = actual.trim().to_ascii_lowercase();
    ChecksumVerification {
        valid_format: true,
        matches: normalized == actual_normalized,
        normalized_expected: Some(normalized),
    }
}

#[cfg(test)]
mod tests {
    use super::{checksum_local, verify_checksum, CHECKSUM_ALGORITHM, CHECKSUM_CHUNK_BYTES};

    const SHA256_EMPTY: &str = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const SHA256_ABC: &str = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

    fn temp_file(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock after epoch")
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "moba-file-checksum-{name}-{}-{unique}.bin",
            std::process::id()
        ));
        std::fs::write(&path, bytes).expect("write test file");
        path
    }

    #[tokio::test]
    async fn hashes_known_vectors() {
        let empty = temp_file("empty", b"");
        let empty_result = checksum_local(&empty.to_string_lossy())
            .await
            .expect("empty checksum");
        assert_eq!(empty_result.algorithm, CHECKSUM_ALGORITHM);
        assert_eq!(empty_result.digest, SHA256_EMPTY);
        assert_eq!(empty_result.size, 0);
        assert_eq!(empty_result.path, empty.to_string_lossy());

        let abc = temp_file("abc", b"abc");
        let abc_result = checksum_local(&abc.to_string_lossy())
            .await
            .expect("abc checksum");
        assert_eq!(abc_result.digest, SHA256_ABC);
        assert_eq!(abc_result.size, 3);

        let _ = std::fs::remove_file(empty);
        let _ = std::fs::remove_file(abc);
    }

    #[tokio::test]
    async fn hashes_across_multiple_chunks() {
        use sha2::{Digest, Sha256};

        let data: Vec<u8> = (0..(CHECKSUM_CHUNK_BYTES * 2 + 123))
            .map(|index| (index % 251) as u8)
            .collect();
        let expected = super::hex_lower(&Sha256::digest(&data));
        let file = temp_file("chunks", &data);
        let result = checksum_local(&file.to_string_lossy())
            .await
            .expect("multi-chunk checksum");
        assert_eq!(result.size, data.len() as u64);
        assert_eq!(result.digest, expected);
        let _ = std::fs::remove_file(file);
    }

    #[tokio::test]
    async fn rejects_directories_missing_paths_and_empty_paths() {
        let root =
            std::env::temp_dir().join(format!("moba-file-checksum-dir-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).expect("create dir");
        assert!(checksum_local(&root.to_string_lossy()).await.is_err());
        assert!(checksum_local(&root.join("missing.bin").to_string_lossy())
            .await
            .is_err());
        assert!(checksum_local("   ").await.is_err());
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn verify_normalizes_prefix_case_whitespace_and_separators() {
        let prefixed = verify_checksum(
            "  SHA256: BA78 16BF-8F01 CFEA 4141 40DE 5DAE 2223 B003 61A3 9617 7A9C B410 FF61 F200 15AD  ",
            SHA256_ABC,
        );
        assert!(prefixed.valid_format);
        assert!(prefixed.matches);
        assert_eq!(prefixed.normalized_expected.as_deref(), Some(SHA256_ABC));

        let bare_upper = verify_checksum(&SHA256_ABC.to_uppercase(), SHA256_ABC);
        assert!(bare_upper.valid_format);
        assert!(bare_upper.matches);

        let mismatch = verify_checksum(SHA256_EMPTY, SHA256_ABC);
        assert!(mismatch.valid_format);
        assert!(!mismatch.matches);

        let invalid = verify_checksum("not-a-sha256", SHA256_ABC);
        assert!(!invalid.valid_format);
        assert!(!invalid.matches);
        assert_eq!(invalid.normalized_expected, None);

        let wrong_length = verify_checksum("abcd", SHA256_ABC);
        assert!(!wrong_length.valid_format);
        assert!(!wrong_length.matches);
    }
}
