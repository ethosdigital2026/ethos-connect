//! Manutenção do app: espaço ocupado pelos perfis do WebView2, limpeza de cache
//! (sem perder login nem mensagens), texto de diagnóstico para suporte e a espera
//! pelo navegador da sessão anterior antes de abrir os perfis de novo.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Instant;

use crate::diario::anotar;

/// Pastas de cache dentro de cada perfil. Logins e mensagens ficam em IndexedDB,
/// Local Storage, Cookies etc., que não são tocados.
const PASTAS_CACHE: &[&str] = &[
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnCache",
    "DawnGraphiteCache",
    "DawnWebGPUCache",
    "Service Worker/CacheStorage",
];

const MARCA_LIMPEZA: &str = "liberar-espaco";
const ARQUIVO_PID: &str = "navegador.pid";

#[derive(Serialize, Clone, Copy, Default)]
#[serde(rename_all = "camelCase")]
pub struct Espaco {
    /// Tudo o que os perfis ocupam (bytes)
    pub total: u64,
    /// Só o cache, que dá para apagar sem perder nada
    pub cache: u64,
}

/// Soma o tamanho de uma pasta (sem seguir atalhos; ignora o que não der para ler)
pub fn tamanho(caminho: &Path) -> u64 {
    let Ok(info) = std::fs::symlink_metadata(caminho) else { return 0 };
    if info.is_file() {
        return info.len();
    }
    if !info.is_dir() {
        return 0;
    }
    std::fs::read_dir(caminho)
        .map(|itens| itens.flatten().map(|e| tamanho(&e.path())).sum())
        .unwrap_or(0)
}

/// Pastas dos perfis: "Default" (a barra) e "WV2Profile_<nome>" (um por login)
fn perfis(pasta_local: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(pasta_local.join("EBWebView"))
        .map(|itens| {
            itens
                .flatten()
                .filter(|e| e.path().is_dir())
                .filter(|e| {
                    let n = e.file_name().to_string_lossy().into_owned();
                    n == "Default" || n.starts_with("WV2Profile_")
                })
                .map(|e| e.path())
                .collect()
        })
        .unwrap_or_default()
}

fn tamanho_cache(pasta_local: &Path) -> u64 {
    perfis(pasta_local)
        .iter()
        .flat_map(|p| PASTAS_CACHE.iter().map(move |c| p.join(c)))
        .map(|c| tamanho(&c))
        .sum()
}

pub fn medir(pasta_local: &Path) -> Espaco {
    let total = perfis(pasta_local).iter().map(|p| tamanho(p)).sum();
    Espaco { total, cache: tamanho_cache(pasta_local) }
}

/// Marca para limpar o cache no próximo início (com o WebView2 ainda fechado)
pub fn marcar_limpeza(pasta_local: &Path) -> std::io::Result<()> {
    std::fs::write(pasta_local.join(MARCA_LIMPEZA), b"1")
}

/// Apaga o cache se estiver marcado. Devolve quantos bytes liberou.
pub fn limpar_se_marcado(pasta_local: &Path) -> Option<u64> {
    let marca = pasta_local.join(MARCA_LIMPEZA);
    if !marca.exists() {
        return None;
    }
    let _ = std::fs::remove_file(&marca);
    let antes = tamanho_cache(pasta_local);
    for perfil in perfis(pasta_local) {
        for c in PASTAS_CACHE {
            let _ = std::fs::remove_dir_all(perfil.join(c));
        }
    }
    let liberado = antes.saturating_sub(tamanho_cache(pasta_local));
    anotar(format!("espaço liberado: {} MB de cache apagados (logins mantidos)", liberado / 1_048_576));
    Some(liberado)
}

// ---------- Navegador da sessão anterior ----------

/// Guarda o processo do navegador do WebView2 que está fechando
pub fn guardar_pid(pasta_local: &Path, pid: u32) {
    let _ = std::fs::write(pasta_local.join(ARQUIVO_PID), pid.to_string());
}

pub fn apagar_pid(pasta_local: &Path) {
    let _ = std::fs::remove_file(pasta_local.join(ARQUIVO_PID));
}

/// Se o navegador da sessão anterior ainda está gravando no disco, espera ele
/// terminar antes de abrir os perfis. Abrir por cima dele é o que derrubava a
/// sessão do WhatsApp quando o app era aberto logo depois de fechar.
pub fn esperar_sessao_anterior(pasta_local: &Path) {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
    };

    let arquivo = pasta_local.join(ARQUIVO_PID);
    let Some(pid) = std::fs::read_to_string(&arquivo).ok().and_then(|t| t.trim().parse::<u32>().ok()) else {
        return;
    };
    let _ = std::fs::remove_file(&arquivo);
    unsafe {
        let Ok(processo) = OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return; // já fechou
        };
        // O número do processo pode ter sido reaproveitado por outro programa
        let mut nome = [0u16; 1024];
        let mut tamanho = nome.len() as u32;
        let ehnavegador = QueryFullProcessImageNameW(processo, PROCESS_NAME_WIN32, PWSTR(nome.as_mut_ptr()), &mut tamanho)
            .is_ok()
            && String::from_utf16_lossy(&nome[..tamanho as usize]).to_lowercase().contains("msedgewebview2");
        if ehnavegador {
            let inicio = Instant::now();
            let r = WaitForSingleObject(processo, 15_000);
            let ms = inicio.elapsed().as_millis();
            if r == WAIT_OBJECT_0 {
                anotar(format!("início: esperei {ms} ms o navegador da sessão anterior terminar de gravar"));
            } else {
                anotar(format!("início: navegador da sessão anterior AINDA aberto depois de {ms} ms"));
            }
        }
        let _ = CloseHandle(processo);
    }
}

// ---------- Diagnóstico ----------

fn versao_windows() -> String {
    use std::os::windows::process::CommandExt;
    const SEM_JANELA: u32 = 0x0800_0000;
    std::process::Command::new("cmd")
        .args(["/c", "ver"])
        .creation_flags(SEM_JANELA)
        .output()
        .ok()
        .map(|s| String::from_utf8_lossy(&s.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "desconhecida".into())
}

fn mb(bytes: u64) -> String {
    format!("{:.0} MB", bytes as f64 / 1_048_576.0)
}

/// Texto para mandar ao suporte: versões, serviços, espaço e o fim do diário
pub fn texto_diagnostico(versao_app: &str, pasta_local: &Path, servicos: &[String]) -> String {
    let mut t = String::new();
    t.push_str("=== Diagnóstico do Ethos Connect ===\n");
    t.push_str(&format!("Gerado em: {}\n", chrono::Local::now().format("%d/%m/%Y %H:%M:%S")));
    t.push_str(&format!("Versão do app: {versao_app}\n"));
    t.push_str(&format!(
        "WebView2: {}\n",
        crate::sistema::versao_webview2().unwrap_or_else(|| "não encontrado".into())
    ));
    t.push_str(&format!("Windows: {}\n", versao_windows()));
    t.push_str(&format!("Serviços abertos agora: {}\n", if servicos.is_empty() { "nenhum".into() } else { servicos.join(", ") }));

    t.push_str("\n--- Espaço dos perfis ---\n");
    for p in perfis(pasta_local) {
        let nome = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let cache: u64 = PASTAS_CACHE.iter().map(|c| tamanho(&p.join(c))).sum();
        t.push_str(&format!("{nome}: {} (cache {})\n", mb(tamanho(&p)), mb(cache)));
    }

    t.push_str("\n--- Diário (últimas linhas) ---\n");
    let diario = std::fs::read_to_string(pasta_local.join("logs").join("diagnostico.log")).unwrap_or_default();
    let linhas: Vec<&str> = diario.lines().collect();
    for l in &linhas[linhas.len().saturating_sub(300)..] {
        t.push_str(l);
        t.push('\n');
    }
    t
}
