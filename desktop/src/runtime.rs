//! The package contains a fixed manifest and individually compressed files.
//! Cache by content and repair missing or damaged files without touching saves.
use anyhow::{Context, Result, ensure};
use flate2::read::ZlibDecoder;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
};

const INDEX: &[u8] = include_bytes!(concat!(env!("GUCIA_RUNTIME"), "/runtime.json"));
const ARCHIVE: &[u8] = include_bytes!(concat!(env!("GUCIA_RUNTIME"), "/runtime.bin"));

fn correct(path: &Path, size: u64, hash: &str) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    if !file
        .metadata()
        .is_ok_and(|m| m.is_file() && m.len() == size)
    {
        return false;
    }
    let mut digest = Sha256::new();
    io::copy(&mut file, &mut digest).is_ok() && format!("{:x}", digest.finalize()) == hash
}

fn unpack(
    root: &Path,
    index: &[u8],
    mut bytes: &[u8],
    startup: &crate::windows::startup::Startup,
    budget: u64,
) -> Result<()> {
    let files: Vec<(String, usize, u64, String)> = serde_json::from_slice(index)?;
    let total = files.iter().map(|entry| entry.2).sum::<u64>().max(1);
    let mut completed = 0;
    let mut shown = 0;
    for (name, packed, size, hash) in files {
        let relative = Path::new(&name);
        ensure!(
            !name.is_empty()
                && !name.contains([':', '\\'])
                && relative
                    .components()
                    .all(|p| matches!(p, Component::Normal(_))),
            "无效的运行环境文件名"
        );
        let (chunk, rest) = bytes
            .split_at_checked(packed)
            .context("运行环境数据不完整")?;
        bytes = rest;
        let path = root.join(relative);
        let percent = 4 + (completed * budget / total) as u8;
        let valid = correct(&path, size, &hash);
        if !valid || percent != shown {
            startup.update(
                if valid {
                    "正在校验定位环境"
                } else {
                    "正在准备定位环境"
                },
                percent,
            );
            shown = percent;
        }
        completed += size;
        if valid {
            continue;
        }
        fs::create_dir_all(path.parent().unwrap())?;
        let temp = path.with_added_extension(format!("{}.part", std::process::id()));
        let result = (|| -> Result<()> {
            let mut out = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp)?;
            let mut input = ZlibDecoder::new(chunk).take(size + 1);
            let count = io::copy(&mut input, &mut out)?;
            out.flush()?;
            drop(out);
            ensure!(
                count == size && correct(&temp, size, &hash),
                "文件校验失败 {name}"
            );
            fs::rename(&temp, &path)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result.with_context(|| format!("无法释放 {name}"))?;
    }
    ensure!(bytes.is_empty(), "运行环境数据不匹配");
    Ok(())
}

pub fn install(
    home: &Path,
    startup: &crate::windows::startup::Startup,
    needs_map: bool,
) -> Result<PathBuf> {
    let version = format!("{:x}", Sha256::digest(INDEX));
    let root = home.join("runtime").join(&version[..16]);
    unpack(
        &root,
        INDEX,
        ARCHIVE,
        startup,
        if needs_map { 26 } else { 88 },
    )
    .with_context(|| {
        format!(
            "定位环境初始化失败，请检查剩余空间和目录权限\n{}",
            root.display()
        )
    })?;
    Ok(root)
}
