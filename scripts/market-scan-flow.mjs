import { homedir } from "node:os";
import { join } from "node:path";

export const INTERVALO_MINIMO_MS = 20_000;
export const PAUSA_DE_LOTE_MS = 120_000;

export class BloqueioDoMl extends Error {}
export class LoginNecessarioDoMl extends BloqueioDoMl {}

export function resolverConfiguracao(args, home = homedir()) {
  const segundos = Number(args.intervalo ?? 20);
  if (typeof args.intervalo === "boolean" || !Number.isFinite(segundos)) {
    throw new Error("Informe um intervalo valido em segundos: --intervalo 30.");
  }
  if (typeof args.perfil === "boolean") throw new Error("Informe o caminho depois de --perfil.");
  const perfil = args.perfil ? String(args.perfil).replace(/^~(?=\/|$)/, home) : join(home, ".automatruth-chrome");
  return { perfil, intervaloMs: Math.max(INTERVALO_MINIMO_MS, segundos * 1000) };
}

function paginaDeLoginOuVerificacao(url) {
  const { pathname, hostname } = new URL(url);
  return /\/gz\/account-verification|\/registration(?:\/|$)|\/login(?:\/|$)|\/captcha(?:\/|$)|\/jms\//i.test(pathname)
    || /^(?:auth|accounts)\./i.test(hostname);
}

function linkDeLogin(page) {
  return page.getByRole("link", { name: /^(?:entre|entrar|iniciar sess[aã]o)$/i }).first();
}

// A confirmacao nao tem temporizador. Credenciais e desafios ficam no navegador.
export async function aguardarLoginDoMl(page, { confirmar, avisar = console.log, retomada = false }) {
  let ultimaResposta;
  const observar = (resposta) => {
    if (resposta.request().isNavigationRequest() && resposta.frame() === page.mainFrame()) ultimaResposta = resposta;
  };
  page.on?.("response", observar);
  try {
    if (!retomada) {
      ultimaResposta = await page.goto("https://www.mercadolivre.com.br/", { waitUntil: "domcontentloaded", timeout: 45_000 });
      try { verificarRespostaDoMl(page, ultimaResposta); }
      catch (erro) { if (!(erro instanceof LoginNecessarioDoMl)) throw erro; }
      const entrar = linkDeLogin(page);
      if (await entrar.isVisible()) {
        try { await entrar.click({ timeout: 15_000 }); }
        catch {
          if (page.isClosed()) throw new BloqueioDoMl("O navegador foi fechado antes de concluir o login.");
          avisar("Clique em Entrar no Chrome para concluir o login manualmente. A coleta ainda nao iniciou.");
        }
      }
    }
    for (;;) {
      if (page.isClosed()) throw new BloqueioDoMl("O navegador foi fechado antes de concluir o login.");
      await confirmar("Confira a conta no Chrome. Conclua o login e qualquer verificacao do Mercado Livre; depois pressione ENTER aqui para continuar. ");
      if (page.isClosed()) throw new BloqueioDoMl("O navegador foi fechado antes de concluir o login.");
      let pendente = false;
      try { verificarRespostaDoMl(page, ultimaResposta); }
      catch (erro) {
        if (!(erro instanceof LoginNecessarioDoMl)) throw erro;
        pendente = true;
      }
      if (!pendente && !(await linkDeLogin(page).isVisible())) return;
      avisar("Login ou verificacao ainda pendente. A coleta continua pausada; conclua no Chrome antes de confirmar.");
    }
  } finally {
    page.off?.("response", observar);
  }
}

export function verificarRespostaDoMl(page, resposta) {
  if (resposta && [403, 429].includes(resposta.status())) {
    throw new BloqueioDoMl(`O Mercado Livre respondeu HTTP ${resposta.status()}. Rodada pausada sem novas buscas. Aguarde e confira as orientacoes na pagina antes de retomar.`);
  }
  if (paginaDeLoginOuVerificacao(page.url())) {
    throw new LoginNecessarioDoMl("O Mercado Livre solicitou login ou verificacao. Aguardando sua acao no navegador.");
  }
  if (resposta && !resposta.ok()) throw new Error(`O Mercado Livre respondeu HTTP ${resposta.status()}.`);
}

// Navegador, API e relogio sao fronteiras externas injetadas para testar sem
// acessar contas reais. Nunca pede o primeiro item antes da confirmacao inicial.
export async function executarFila({
  prepararSessao, pedirItem, capturar, gravar, esperar,
  intervaloMs = INTERVALO_MINIMO_MS, avisar = console.log,
  aoResultado = () => {}, aoErro = () => {}, navegadorAberto = () => true
}) {
  await prepararSessao({ retomada: false });
  const intervalo = Math.max(INTERVALO_MINIMO_MS, intervaloMs);
  let feitos = 0;
  let falhas = 0;
  let tentativas = 0;
  for (;;) {
    if (!navegadorAberto()) throw new BloqueioDoMl("O navegador foi fechado. A rodada foi interrompida.");
    const proximo = await pedirItem();
    if (proximo.done) break;
    if (proximo.retry) { await esperar(intervalo); continue; }
    const nome = proximo.item.nome;
    try {
      let cards;
      for (;;) {
        const pausa = tentativas > 0 && tentativas % 10 === 0 ? Math.max(PAUSA_DE_LOTE_MS, intervalo) : intervalo;
        if (pausa >= PAUSA_DE_LOTE_MS) avisar(`Pausa entre blocos de buscas: ${pausa / 1000} segundos.`);
        await esperar(pausa);
        if (!navegadorAberto()) throw new BloqueioDoMl("O navegador foi fechado. A rodada foi interrompida.");
        tentativas += 1;
        try {
          cards = await capturar(nome);
          break;
        } catch (erro) {
          if (!(erro instanceof LoginNecessarioDoMl)) throw erro;
          avisar(erro.message);
          await prepararSessao({ retomada: true });
        }
      }
      const resultado = await gravar(proximo.item, cards);
      feitos += 1;
      aoResultado({ proximo, cards, resultado });
    } catch (erro) {
      if (erro instanceof BloqueioDoMl) throw erro;
      if (!navegadorAberto()) throw new BloqueioDoMl("O navegador foi fechado. A rodada foi interrompida.");
      falhas += 1;
      aoErro({ nome, erro });
    }
  }
  return { feitos, falhas };
}
