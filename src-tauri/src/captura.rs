//! Print da tela: abre o recorte do Windows e, quando a imagem chega na área de
//! transferência, cola na conversa aberta. O WhatsApp mostra a prévia com campo de
//! legenda antes de enviar, então nada é mandado sem a pessoa confirmar.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;
use windows::Win32::System::DataExchange::{GetClipboardSequenceNumber, IsClipboardFormatAvailable};

use crate::diario::anotar;

/// Formato de imagem (bitmap) na área de transferência
const CF_DIB: u32 = 8;
/// Quanto tempo esperar a pessoa recortar
const LIMITE: Duration = Duration::from_secs(120);

/// Cada clique no botão começa uma rodada nova e cancela a anterior
static RODADA: AtomicU64 = AtomicU64::new(0);

/// `colar_em`: rótulo do webview onde colar (o WhatsApp aberto) ou None para só copiar
pub fn capturar(app: &AppHandle, colar_em: Option<String>) -> Result<(), String> {
    let rodada = RODADA.fetch_add(1, Ordering::SeqCst) + 1;
    let inicial = unsafe { GetClipboardSequenceNumber() };
    app.opener()
        .open_url("ms-screenclip:", None::<&str>)
        .map_err(|e| format!("Não consegui abrir o recorte de tela do Windows: {e}"))?;

    let app = app.clone();
    std::thread::spawn(move || {
        let inicio = Instant::now();
        while inicio.elapsed() < LIMITE {
            std::thread::sleep(Duration::from_millis(150));
            if RODADA.load(Ordering::SeqCst) != rodada {
                return;
            }
            let agora = unsafe { GetClipboardSequenceNumber() };
            if agora != inicial && unsafe { IsClipboardFormatAvailable(CF_DIB) }.is_ok() {
                // A ferramenta de recorte ainda está fechando; deixa o foco voltar
                std::thread::sleep(Duration::from_millis(350));
                let a = app.clone();
                let alvo = colar_em.clone();
                let _ = app.run_on_main_thread(move || entregar(&a, alvo));
                return;
            }
        }
        anotar("print: tempo esgotado sem imagem (recorte cancelado?)");
    });
    Ok(())
}

fn avisar_copiado(app: &AppHandle) {
    let _ = app
        .notification()
        .builder()
        .title("Print copiado")
        .body("Clique na conversa e aperte Ctrl+V para colar.")
        .show();
}

fn entregar(app: &AppHandle, colar_em: Option<String>) {
    let (Some(janela), Some(webview)) = (app.get_window("principal"), colar_em.and_then(|l| app.get_webview(&l))) else {
        anotar("print: imagem copiada (só área de transferência)");
        avisar_copiado(app);
        return;
    };
    let _ = janela.unminimize();
    let _ = janela.set_focus();
    let _ = webview.set_focus();
    let hwnd = janela.hwnd().ok().map(|h| h.0 as isize);
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(250));
        // Só aperta Ctrl+V se o Ethos Connect está mesmo na frente; senão colaria
        // em outro programa (ex.: o editor do recorte do Windows 11)
        let na_frente = unsafe { windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow() }.0 as isize;
        if hwnd == Some(na_frente) {
            unsafe { ctrl_v() };
            anotar("print: imagem colada na conversa");
        } else {
            anotar("print: imagem copiada; o app não estava na frente para colar");
            avisar_copiado(&app);
        }
    });
}

unsafe fn ctrl_v() {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY,
        VK_CONTROL, VK_V,
    };
    let tecla = |vk: VIRTUAL_KEY, solta: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: if solta { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let entradas = [tecla(VK_CONTROL, false), tecla(VK_V, false), tecla(VK_V, true), tecla(VK_CONTROL, true)];
    SendInput(&entradas, std::mem::size_of::<INPUT>() as i32);
}
