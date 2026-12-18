#![windows_subsystem = "windows"]
use std::{
    env, fs,
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    path::Path,
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    window::WindowBuilder,
};
use wry::{WebContext, WebViewBuilder, WebViewBuilderExtWindows};

const HOME: &str = "https://lingua.localhost/";
fn alert(text: &str) {
    let message: Vec<_> = text.encode_utf16().chain([0]).collect();
    unsafe {
        windows_sys::Win32::UI::WindowsAndMessaging::MessageBoxW(
            std::ptr::null_mut(),
            message.as_ptr(),
            windows_sys::core::w!("Lingua Scripter"),
            0x10,
        );
    }
}

struct Service(Child);
impl Drop for Service {
    fn drop(&mut self) {
        drop(self.0.stdin.take());
        let _ = self.0.wait();
    }
}
fn start(
    root: &Path,
    data: &Path,
    proxy: tao::event_loop::EventLoopProxy<String>,
) -> Result<Service, Box<dyn std::error::Error>> {
    let runtime = root.join("runtime");
    fs::create_dir_all(&data)?;
    let mut service = Service(
        Command::new(runtime.join("node.exe"))
            .current_dir(&runtime)
            .arg("worker.cjs")
            .env("LINGUA_DESKTOP_DATA", data)
            .creation_flags(0x08000000)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(fs::File::create(root.join("startup.log"))?)
            .spawn()?,
    );
    let stdout = service.0.stdout.take().unwrap();
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if line == "LINGUA_READY" {
                let _ = tx.send(());
            } else if line.starts_with('{') {
                let _ = proxy.send_event(line);
            }
        }
    });
    if rx.recv_timeout(Duration::from_secs(180)).is_err() {
        let _ = service.0.kill();
        return Err("Could not open the SQLite library. See startup.log for details.".into());
    }
    Ok(service)
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let exe = env::current_exe()?;
    let root = exe.parent().unwrap();
    let data = if root.join("use-project-library.local").exists() {
        root.parent().unwrap().join("data")
    } else {
        root.join("data")
    };
    fs::create_dir_all(&data)?;
    let lock = fs::File::create(data.join("app.lock"))?;
    lock.try_lock()
        .map_err(|_| "This library is already open.")?;
    let events = EventLoopBuilder::<String>::with_user_event().build();
    let mut service = Some(start(root, &data, events.create_proxy())?);
    let mut pipe = service.as_mut().unwrap().0.stdin.take().unwrap();
    let (tx, rx) = mpsc::channel::<String>();
    let shutdown = tx.clone();
    thread::spawn(move || {
        for line in rx {
            if line.is_empty() || writeln!(pipe, "{line}").is_err() {
                break;
            }
        }
    });
    let assets = root.join("runtime/dist");
    let window = WindowBuilder::new()
        .with_title("Lingua Scripter")
        .with_inner_size(LogicalSize::new(1280, 840))
        .with_maximized(true)
        .build(&events)?;
    let mut context = WebContext::new(Some(root.join("data/webview")));
    let view = WebViewBuilder::new_with_web_context(&mut context)
        .with_https_scheme(true)
        .with_custom_protocol("lingua".into(), move |_, req| {
            let path = req.uri().path();
            let name = path.rsplit('/').next().unwrap_or("");
            let safe = name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b".-_".contains(&b));
            let file = match path {
                "/" => Some((assets.join("index.html"), "text/html; charset=utf-8")),
                _ if safe && path.starts_with("/assets/") && name.ends_with(".js") => {
                    Some((assets.join("assets").join(name), "text/javascript"))
                }
                _ if safe && path.starts_with("/assets/") && name.ends_with(".css") => {
                    Some((assets.join("assets").join(name), "text/css"))
                }
                _ if safe && path.starts_with("/project_images/") && name.ends_with(".png") => {
                    Some((data.join("project_images").join(name), "image/png"))
                }
                _ => None,
            };
            if let Some((file, mime)) = file {
                if let Ok(bytes) = fs::read(file) {
                    return wry::http::Response::builder()
                        .header("Content-Type", mime)
                        .body(bytes.into())
                        .unwrap();
                }
            }
            wry::http::Response::builder()
                .status(404)
                .body(vec![].into())
                .unwrap()
        })
        .with_ipc_handler(move |req| {
            if req.uri().to_string().starts_with(HOME) && !req.body().contains(['\r', '\n']) {
                let _ = tx.send(req.into_body());
            }
        })
        .with_url("lingua://localhost/")
        .with_navigation_handler(|url| url.starts_with(HOME) || url == "lingua://localhost/")
        .with_hotkeys_zoom(true)
        .build(&window)?;
    let mut closing = None;
    events.run(move |event, _, control| {
        let _guard = &lock;
        let now = Instant::now();
        *control = ControlFlow::WaitUntil(closing.unwrap_or(now + Duration::from_secs(2)));
        match event {
            Event::UserEvent(line) => {
                let _ = view.evaluate_script(&format!("window.linguaReply?.({line})"));
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } if closing.is_none() => {
                let _ = view.evaluate_script("window.dispatchEvent(new Event('pagehide'))");
                window.set_visible(false);
                closing = Some(now + Duration::from_millis(900));
                *control = ControlFlow::WaitUntil(closing.unwrap());
            }
            Event::MainEventsCleared => {
                if closing.is_some_and(|end| now >= end) {
                    let _ = shutdown.send(String::new());
                    drop(service.take());
                    *control = ControlFlow::Exit;
                } else if let Some(child) = service.as_mut() {
                    if matches!(child.0.try_wait(), Ok(Some(_))) {
                        alert("Library service stopped. Please restart Lingua Scripter.");
                        *control = ControlFlow::Exit;
                    }
                }
            }
            _ => (),
        }
    });
}
fn main() {
    if let Err(error) = run() {
        alert(&error.to_string());
        std::process::exit(1);
    }
}
