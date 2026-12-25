//! A small, non-activating native window. It can paint before the runtime
//! has been unpacked and before WebView2 is available.
use super::wide;
use std::{cell::Cell, ptr, sync::mpsc, thread, time::Duration};
use windows_sys::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM},
    Graphics::Gdi::*,
    UI::{
        HiDpi::{
            DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, GetDpiForWindow,
            SetThreadDpiAwarenessContext,
        },
        Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
        WindowsAndMessaging::*,
    },
};

type Step = (&'static str, u8);
pub struct Startup(Option<(mpsc::Sender<Step>, thread::JoinHandle<()>)>);

impl Startup {
    pub fn show(enabled: bool) -> Self {
        if !enabled {
            return Self(None);
        }
        let (tx, rx) = mpsc::channel();
        Self(
            thread::Builder::new()
                .name("startup".into())
                .spawn(move || show(rx))
                .ok()
                .map(|handle| (tx, handle)),
        )
    }

    pub fn update(&self, label: &'static str, percent: u8) {
        if let Some((sender, _)) = &self.0 {
            let _ = sender.send((label, percent));
        }
    }
}

impl Drop for Startup {
    fn drop(&mut self) {
        if let Some((tx, thread)) = self.0.take() {
            drop(tx);
            let _ = thread.join();
        }
    }
}

fn show(rx: mpsc::Receiver<Step>) {
    unsafe {
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        let mut cursor = POINT::default();
        GetCursorPos(&mut cursor);
        let monitor = MonitorFromPoint(cursor, MONITOR_DEFAULTTOPRIMARY);
        let mut info = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(monitor, &mut info) == 0 {
            return;
        }
        let area = info.rcWork;
        let hwnd = CreateWindowExW(
            WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            wide("STATIC").as_ptr(),
            wide("随行地图 · 正在启动").as_ptr(),
            WS_POPUP,
            area.left,
            area.top,
            1,
            1,
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null(),
        );
        if hwnd.is_null() {
            return;
        }
        let dpi = GetDpiForWindow(hwnd) as i32;
        let w = (420 * dpi / 96).min(area.right - area.left);
        let h = 138 * dpi / 96;
        let current = Cell::<Step>::new(("正在检查地图目录", 2));
        // The stack slot remains valid on this window's sole UI thread until
        // RemoveWindowSubclass. Repaints only borrow it inside the callback.
        if SetWindowSubclass(hwnd, Some(paint), 1, ptr::from_ref(&current) as usize) == 0 {
            DestroyWindow(hwnd);
            return;
        }
        SetWindowPos(
            hwnd,
            HWND_TOP,
            (area.left + area.right - w) / 2,
            (area.top + area.bottom - h) / 2,
            w,
            h,
            SWP_SHOWWINDOW | SWP_NOACTIVATE,
        );
        UpdateWindow(hwnd);
        loop {
            let mut msg = MSG::default();
            while PeekMessageW(&mut msg, ptr::null_mut(), 0, 0, PM_REMOVE) != 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            if IsWindow(hwnd) == 0 {
                break;
            }
            match rx.recv_timeout(Duration::from_millis(28)) {
                Ok(step) => {
                    let next = rx.try_iter().last().unwrap_or(step);
                    if current.get() != next {
                        current.set(next);
                        InvalidateRect(hwnd, ptr::null(), 0);
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => (),
            }
        }
        RemoveWindowSubclass(hwnd, Some(paint), 1);
        DestroyWindow(hwnd);
    }
}

unsafe extern "system" fn paint(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _: usize,
    data: usize,
) -> LRESULT {
    unsafe {
        if msg == WM_ERASEBKGND {
            return 1;
        }
        if msg != WM_PAINT {
            return DefSubclassProc(hwnd, msg, wp, lp);
        }
        let mut ps = PAINTSTRUCT::default();
        let dc = BeginPaint(hwnd, &mut ps);
        let mut area = RECT::default();
        GetClientRect(hwnd, &mut area);
        let mem = CreateCompatibleDC(dc);
        let bitmap = CreateCompatibleBitmap(dc, area.right, area.bottom);
        let prev = SelectObject(mem, bitmap);
        draw(
            mem,
            area.right,
            area.bottom,
            (*(data as *const Cell<Step>)).get(),
        );
        BitBlt(dc, 0, 0, area.right, area.bottom, mem, 0, 0, SRCCOPY);
        SelectObject(mem, prev);
        DeleteObject(bitmap);
        DeleteDC(mem);
        EndPaint(hwnd, &ps);
    }
    0
}

fn draw(dc: HDC, w: i32, h: i32, (label, percent): Step) {
    // COLORREF values are BGR. Match the companion's navy and warm gold.
    const GOLD: u32 = 0x8dc8e5;
    const SOFT: u32 = 0xafbcc4;
    let px = |v| (v * h + 69) / 138;
    let pad = px(26);
    unsafe {
        SelectObject(dc, GetStockObject(DC_BRUSH));
        SelectObject(dc, GetStockObject(DC_PEN));
        SetDCPenColor(dc, 0x56829c);
        SetDCBrushColor(dc, 0x251914);
        Rectangle(dc, 0, 0, w, h);
        SetBkMode(dc, TRANSPARENT as i32);
        let text = |value: &str, x: i32, y: i32, size: i32, color: u32, align: u32| {
            let font = CreateFontW(
                -px(size),
                0,
                0,
                0,
                if size > 16 { 650 } else { 450 },
                0,
                0,
                0,
                DEFAULT_CHARSET as u32,
                0,
                0,
                CLEARTYPE_QUALITY as u32,
                0,
                wide("Microsoft YaHei UI").as_ptr(),
            );
            let old = SelectObject(dc, font);
            SetTextColor(dc, color);
            let mut rect = RECT {
                left: x,
                top: px(y),
                right: w - pad,
                bottom: h,
            };
            DrawTextW(
                dc,
                wide(value).as_ptr(),
                -1,
                &mut rect,
                DT_SINGLELINE | DT_NOPREFIX | align,
            );
            SelectObject(dc, old);
            DeleteObject(font);
        };
        SetDCPenColor(dc, GOLD);
        SetDCBrushColor(dc, 0x31221b);
        Ellipse(dc, pad, px(22), pad + px(36), px(58));
        let points = [(18, 5), (28, 28), (18, 22), (8, 28)].map(|(x, y)| POINT {
            x: pad + px(x),
            y: px(22 + y),
        });
        SetDCBrushColor(dc, GOLD);
        Polygon(dc, points.as_ptr(), points.len() as i32);
        text("随行地图", pad + px(48), 23, 22, 0xb4e1f5, DT_LEFT);
        text(
            concat!("v", env!("CARGO_PKG_VERSION")),
            pad,
            29,
            14,
            SOFT,
            DT_RIGHT,
        );
        text(label, pad, 72, 15, 0xdce9ef, DT_LEFT);
        text(&format!("{percent}%"), pad, 72, 15, GOLD, DT_RIGHT);
        let edge = w - pad;
        for (color, right) in [
            (0x403b39, edge),
            (GOLD, pad + (edge - pad) * i32::from(percent) / 100),
        ] {
            SetDCBrushColor(dc, color);
            SetDCPenColor(dc, color);
            Rectangle(dc, pad, px(106), right, px(110));
        }
    }
}

#[test]
fn preview_startup_at_two_scales() {
    use std::{fs, path::Path};
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("target/preview");
    fs::create_dir_all(&folder).unwrap();
    for scale in [1, 2] {
        let (w, h) = (420 * scale, 138 * scale);
        let mut info = BITMAPINFO::default();
        info.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        info.bmiHeader.biWidth = w;
        info.bmiHeader.biHeight = -h;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        let mut pixels = ptr::null_mut();
        let mut rgb = Vec::new();
        unsafe {
            let dc = CreateCompatibleDC(ptr::null_mut());
            let bitmap =
                CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut pixels, ptr::null_mut(), 0);
            assert!(!bitmap.is_null() && !pixels.is_null());
            let old = SelectObject(dc, bitmap);
            draw(dc, w, h, ("正在载入随行设置和收录进度", 88));
            GdiFlush();
            for px in std::slice::from_raw_parts(pixels.cast::<u8>(), (w * h * 4) as usize)
                .as_chunks::<4>()
                .0
            {
                rgb.extend_from_slice(&[px[2], px[1], px[0]]);
            }
            SelectObject(dc, old);
            DeleteObject(bitmap);
            DeleteDC(dc);
        }
        let bar = ((w * 107 * scale + w / 2) * 3) as usize;
        assert_eq!(&rgb[bar..bar + 3], &[229, 200, 141]);
        let output = fs::File::create(folder.join(format!("startup-{scale}x.png"))).unwrap();
        let mut encoder = png::Encoder::new(output, w as u32, h as u32);
        encoder.set_color(png::ColorType::Rgb);
        encoder
            .write_header()
            .unwrap()
            .write_image_data(&rgb)
            .unwrap();
    }
}
