//! The release uses a small original compass icon. No images from the map
//! or the game are copied into either Windows executable.
use std::{env, fs, path::PathBuf, process::Command};

fn pixel(x: f64, y: f64) -> [u8; 4] {
    let r = x.hypot(y);
    let gold = [245, 208, 130, 255];
    if r > 0.99 {
        return [0; 4];
    }
    if r > 0.90 || (r - 0.77).abs() < 0.017 || (r > 0.67 && x.abs().min(y.abs()) < 0.035) {
        return gold;
    }
    // Tilt the double-faceted pointer slightly east of north.
    let (x, y) = (0.94 * x + 0.342 * y, -0.342 * x + 0.94 * y);
    if y > x.abs() * 2.4 - 0.68 && y < x.abs() * 0.7 + 0.34 {
        return if x < 0.0 { [255, 246, 208, 255] } else { gold };
    }
    [24, 31, 48, 255]
}

fn icon() -> Vec<u8> {
    let sizes = [16u32, 24, 32, 48, 64, 128, 256];
    let mut data = vec![0, 0, 1, 0, sizes.len() as u8, 0];
    let mut offset = 6 + 16 * sizes.len() as u32;
    let mut images = Vec::new();
    for size in sizes {
        let mask = size.div_ceil(32) * 4 * size;
        let bytes = 40 + 4 * size * size + mask;
        data.extend([size as u8, size as u8, 0, 0, 1, 0, 32, 0]);
        data.extend(bytes.to_le_bytes());
        data.extend(offset.to_le_bytes());
        offset += bytes;
        for value in [
            40,
            size,
            size * 2,
            1 | 32 << 16,
            0,
            4 * size * size,
            0,
            0,
            0,
            0,
        ] {
            images.extend(value.to_le_bytes());
        }
        for row in (0..size).rev() {
            for col in 0..size {
                let mut color = [0u32; 4];
                for i in 0..16 {
                    let norm = |n, d| {
                        (f64::from(n) + (f64::from(d) + 0.5) / 4.0) * 2.0 / f64::from(size) - 1.0
                    };
                    let sample = pixel(norm(col, i % 4), norm(row, i / 4));
                    for (c, v) in color.iter_mut().zip(sample) {
                        *c += u32::from(v);
                    }
                }
                let [r, g, b, a] = color;
                let count = (a / 255).max(1);
                images.extend([
                    (b / count) as u8,
                    (g / count) as u8,
                    (r / count) as u8,
                    (a / 16) as u8,
                ]);
            }
        }
        images.resize(images.len() + mask as usize, 0);
    }
    data.extend(images);
    data
}

fn main() {
    println!("cargo:rerun-if-env-changed=GUCIA_PACKAGE");
    println!("cargo:rerun-if-changed=tools/windows.rc");
    if env::var_os("GUCIA_PACKAGE").is_none() {
        return;
    }
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    fs::write(out.join("compass.ico"), icon()).unwrap();
    let template = include_str!("tools/windows.rc");
    let version = env!("CARGO_PKG_VERSION");
    for (bin, label) in [
        ("gucia-companion", "白银之城 · 随行地图"),
        ("gucia-compat", "随行地图 · 按键兼容助手"),
    ] {
        let rc = template
            .replace("@LABEL@", label)
            .replace("@BIN@", bin)
            .replace("@VERSION@", version)
            .replace("@NUM@", &version.replace('.', ","));
        fs::write(out.join("app.rc"), rc).unwrap();
        let target = format!("{bin}.res");
        let status = Command::new("rc.exe")
            .current_dir(&out)
            .args(["/nologo", "/c65001", "/fo", &target, "app.rc"])
            .status()
            .expect("Run from x64 Native Tools Command Prompt with Windows SDK rc.exe");
        assert!(status.success(), "Resource compiler failed");
        println!(
            "cargo:rustc-link-arg-bin={bin}={}",
            out.join(target).display()
        );
    }
}
