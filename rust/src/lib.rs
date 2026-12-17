//! RBLibrary, Rust half: the shared back-end code every Railblade app builds on.
//!
//! Apps depend on it through Cargo as a git dependency pinned to a version tag
//! on GitHub (see the README). Nothing has moved in yet; each later step moves
//! one piece across from Swiss RB Knife.

/// This copy's version, taken from Cargo.toml at compile time. Kept equal to
/// package.json and src/index.ts by tests/version.test.mjs.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[cfg(test)]
mod tests {
    #[test]
    fn version_is_a_full_semver_number() {
        let parts: Vec<&str> = super::VERSION.split('.').collect();
        assert_eq!(parts.len(), 3, "VERSION should be major.minor.patch, got {}", super::VERSION);
        for part in parts {
            assert!(part.parse::<u32>().is_ok(), "{part} in {} is not a number", super::VERSION);
        }
    }
}
