use crate::{AppState, Mode};
use semver::Version;
use serde::Deserialize;
use std::time::Duration;
use tauri::State;

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    state: String,
    size: u64,
}

fn installer(version: &Version, os: &str) -> Result<String, &'static str> {
    match os {
        "windows" => Ok(format!("Nevis_{version}_x64-setup.exe")),
        "macos" => Ok(format!("Nevis_{version}_universal.dmg")),
        _ => Err("Unsupported platform"),
    }
}

fn stable(value: &str) -> Result<Version, &'static str> {
    Version::parse(value)
        .ok()
        .filter(|v| v.pre.is_empty() && v.build.is_empty())
        .ok_or("Invalid stable version")
}

fn available(
    release: &Release,
    current: &Version,
    os: &str,
) -> Result<Option<String>, &'static str> {
    if release.draft || release.prerelease {
        return Ok(None);
    }
    let version = stable(
        release
            .tag_name
            .strip_prefix("nx/v")
            .ok_or("Unexpected release tag")?,
    )?;
    if version <= *current {
        return Ok(None);
    }
    let name = installer(&version, os)?;
    if !release
        .assets
        .iter()
        .any(|a| a.name == name && a.state == "uploaded" && a.size > 0)
    {
        return Err("Installer unavailable");
    }
    Ok(Some(version.to_string()))
}

#[tauri::command]
pub async fn check_desktop_update(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<String>, &'static str> {
    if state.mode != Mode::Normal || !matches!(std::env::consts::OS, "windows" | "macos") {
        return Ok(None);
    }
    let release = latest_release(&state.http).await?;
    available(&release, &app.package_info().version, std::env::consts::OS)
}

async fn latest_release(client: &reqwest::Client) -> Result<Release, &'static str> {
    // Public metadata only. Never go through the authenticated workspace transport.
    let mut response = client
        .get("https://api.github.com/repos/0xVexor/Nevis/releases/latest")
        .header("User-Agent", "Nevis-Desktop")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|_| "Release check failed")?;
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Incomplete release data")?
    {
        if body.len() + chunk.len() > 512 * 1024 {
            return Err("Release data too large");
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).map_err(|_| "Invalid release data")
}

#[tauri::command]
pub async fn open_desktop_update(
    app: tauri::AppHandle,
    version: String,
) -> Result<(), &'static str> {
    // Construct the URL from a numeric version, never accept a URL or command from the WebView.
    let version = stable(&version)?;
    if version <= app.package_info().version {
        return Err("Not a newer release");
    }
    let name = installer(&version, std::env::consts::OS)?;
    let url = format!("https://github.com/0xVexor/Nevis/releases/download/nx/v{version}/{name}");
    tauri::async_runtime::spawn_blocking(move || open_browser(&url))
        .await
        .map_err(|_| "Browser launch failed")?
        .then_some(())
        .ok_or("Could not open browser")
}

#[cfg(windows)]
fn open_browser(url: &str) -> bool {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

    let target: Vec<u16> = url.encode_utf16().chain([0]).collect();
    // SAFETY: target is a live NUL-terminated UTF-16 URL. Null optional parameters
    // request the system's default HTTPS handler, with no executable arguments.
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            null(),
            target.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    result as isize > 32
}

#[cfg(not(windows))]
fn open_browser(url: &str) -> bool {
    // installer() rejects platforms other than Windows and macOS.
    std::process::Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .is_ok_and(|s| s.success())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires access to the public GitHub releases API"]
    async fn published_release_has_both_installers() {
        let client = reqwest::Client::new();
        let release = latest_release(&client).await.unwrap();
        for os in ["windows", "macos"] {
            assert!(available(&release, &Version::new(0, 0, 0), os)
                .unwrap()
                .is_some());
        }
    }

    fn release() -> Release {
        serde_json::from_str(
            r#"{"tag_name":"nx/v0.2.10","draft":false,"prerelease":false,"assets":[
            {"name":"Nevis_0.2.10_x64-setup.exe","state":"uploaded","size":123},
            {"name":"Nevis_0.2.10_universal.dmg","state":"uploaded","size":456}
        ]}"#,
        )
        .unwrap()
    }

    #[test]
    fn stable_release_replaces_its_release_candidate() {
        let candidate = Version::parse("0.2.10-rc.1").unwrap();
        for os in ["macos", "windows"] {
            assert_eq!(
                available(&release(), &candidate, os).unwrap().as_deref(),
                Some("0.2.10")
            );
        }
    }

    #[test]
    fn stable_upgrade_requires_the_platform_installer() {
        let current = Version::new(0, 2, 9);
        for os in ["macos", "windows"] {
            assert_eq!(
                available(&release(), &current, os).unwrap().as_deref(),
                Some("0.2.10")
            );
            for patch in [10, 11] {
                assert_eq!(
                    available(&release(), &Version::new(0, 2, patch), os),
                    Ok(None)
                );
            }
        }
        let mut pending = release();
        pending.assets[0].state = "new".into();
        assert!(available(&pending, &current, "windows").is_err());
    }

    #[test]
    fn untrusted_versions_and_preview_releases_are_excluded() {
        for value in [
            "0.2.10/other",
            "0.2.10-beta",
            "0.2.10+test",
            "https://example.com",
        ] {
            assert!(stable(value).is_err());
        }
        let current = Version::new(0, 2, 9);
        for hidden in [
            Release {
                draft: true,
                ..release()
            },
            Release {
                prerelease: true,
                ..release()
            },
        ] {
            assert_eq!(available(&hidden, &current, "windows"), Ok(None));
        }
    }
}
