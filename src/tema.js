// Tema claro/escuro das telas internas (calculadora, bloco de notas).
// Lê a escolha nas configurações e acompanha as mudanças feitas na barra.
(function () {
  const tauri = window.__TAURI__;
  const escuroDoWindows = window.matchMedia('(prefers-color-scheme: dark)');
  let escolha = 'claro';

  const aplicar = () => {
    const escuro = escolha === 'escuro' || (escolha === 'sistema' && escuroDoWindows.matches);
    document.documentElement.dataset.tema = escuro ? 'escuro' : 'claro';
  };

  escuroDoWindows.addEventListener('change', aplicar);
  aplicar();

  if (!tauri) return;
  tauri.core.invoke('carregar_config').then((texto) => {
    try { escolha = JSON.parse(texto || '{}').tema || 'claro'; } catch { escolha = 'claro'; }
    aplicar();
  }).catch(() => {});
  tauri.event.listen('tema', ({ payload }) => {
    escolha = payload || 'claro';
    aplicar();
  });
})();
