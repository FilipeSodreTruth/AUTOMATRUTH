"use client";
import React, { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Database,
  ExternalLink,
  Package,
  SearchCheck,
} from "lucide-react";
import type { Evidence, Message } from "./useProjectAssistant";
import styles from "./assistant.module.css";
export function AssistantMessageContent({ content }: { content: string }) {
  return (
    <div className={styles.markdown}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className={styles.markdownTable}>
              <table>{children}</table>
            </div>
          ),
          img: ({ alt }) => (
            <span className={styles.muted}>{alt || "Imagem"}</span>
          ),
          a: ({ href, children }) =>
            href && /^(https?:\/\/|\/[^/])/.test(href) ? (
              <a
                href={href}
                target={href.startsWith("http") ? "_blank" : undefined}
                rel="noopener noreferrer"
              >
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {content}
      </Markdown>
    </div>
  );
}
function Source({ item }: { item: Evidence }) {
  const result =
    item.result && typeof item.result === "object"
      ? (item.result as Record<string, any>)
      : {};
  const products = Array.isArray(result.products)
    ? result.products
    : result.product
      ? [result.product]
      : [];
  const workspace = item.tool.startsWith("workspace_");
  const discovery = item.tool === "workspace_describe";
  const provenance = Array.isArray(result.sources)
    ? result.sources.filter((source: unknown) => source && typeof source === "object")
    : [];
  const workspaceLocal = provenance.some((source: any) => source.source === "local");
  const workspaceRemote = provenance.some((source: any) => source.source === "bling" || source.source === "bling_official");
  const workspaceLabel = discovery ? "Fontes disponíveis" : workspace
    ? workspaceLocal && workspaceRemote ? "Catálogo do projeto e Bling"
      : workspaceRemote ? "Bling" : workspaceLocal ? "Catálogo do projeto" : "Análise de dados"
    : null;
  const official =
    result.source === "bling_official" ||
    result.connection === "bling_official";
  const remote =
    workspaceRemote ||
    official ||
    item.tool.startsWith("bling_read_") ||
    result.connection === "bling_readonly" ||
    result.source === "bling" ||
    products.some((p: any) => p.source === "bling");
  const label = item.tool === "assistant_review" ? "Revisão da resposta" : item.tool === "assistant_diagnostic" ? "Execução do assistente" : workspaceLabel ?? (official
    ? "Bling oficial"
    : item.tool === "get_product_errors"
      ? "Registros do produto"
      : item.tool === "project_summary"
        ? "Dados do projeto"
        : item.tool === "get_comparison_result"
          ? "Conferência da planilha"
          : remote
            ? "Bling"
            : "Catálogo do projeto");
  const time =
    typeof result.checkedAt === "string" ? new Date(result.checkedAt) : null;
  return (
    <details className={styles.source}>
      <summary>
        {remote ? <Database size={13} /> : <SearchCheck size={13} />}
        <span>{label}</span>
        {products.length > 0 && (
          <span className={styles.sourceCount}>{products.length}</span>
        )}
        {item.tool === "count_products" && typeof result.total === "number" && (
          <span className={styles.sourceCount}>
            {result.total.toLocaleString("pt-BR")}
          </span>
        )}
        <ChevronDown size={12} />
      </summary>
      <div className={styles.sourceContent}>
        {discovery && <p>Descoberta de fontes e campos disponíveis; não verifica registros.</p>}
        {item.tool === "assistant_review" && (
          <>
            <p>{result.status === "capability_only" ? "Explicação baseada nos limites e recursos deste assistente; não verifica registros da conta." : result.status === "corrected" ? "A resposta foi ajustada após confronto com os dados consultados." : result.status === "supported" ? "A redação passou por uma checagem adicional contra as evidências. Essa revisão não garante ausência de erros." : result.status === "inconclusive" ? "A revisão encontrou lacunas que impedem sustentar a conclusão completa." : "A revisão final não pôde ser concluída."}</p>
            {Array.isArray(result.issues) && result.issues.slice(0,8).map((issue:any,index:number)=><p key={index}>{String(issue.description || "Inconsistência nas evidências.")}</p>)}
          </>
        )}
        {item.tool === "assistant_diagnostic" && <p>{typeof result.code === "string" && result.code.startsWith("ASSISTANT_") ? "A execução foi interrompida por um limite de uso, custo ou configuração do assistente. As consultas já concluídas foram preservadas." : result.code === "MODEL_MALFORMED_FUNCTION_CALL" ? "O modelo produziu uma chamada de ferramenta inválida. A execução registrou a falha e limitou as tentativas de recuperação." : result.code === "MODEL_NETWORK_ERROR" ? "A comunicação com o provedor de IA falhou; as consultas concluídas foram preservadas." : result.code === "MODEL_OUTPUT_TRUNCATED" ? "A saída do modelo foi truncada pelo provedor e descartada." : "O provedor retornou uma saída inválida ou indisponível; os dados já consultados foram preservados."}</p>}
        {workspace && !discovery && typeof result.rowCount === "number" && (
          <>
            <p>{result.rowCount.toLocaleString("pt-BR")} registros na tabela consultada; {typeof result.returned === "number" ? result.returned : 0} exibidos nesta amostra.{result.hasMore === true ? " Há outras linhas armazenadas além desta amostra." : ""}</p>
            {Array.isArray(result.columns) && result.columns.slice(0,10).map((column:any,index:number)=>typeof column.nonNullCount === "number" && <p key={index}>
              {column.name === "price" ? "Preço" : String(column.name)}: {column.nonNullCount} valores não nulos, {typeof column.nullCount === "number" ? column.nullCount : 0} nulos, {typeof column.missingCount === "number" ? column.missingCount : 0} ausentes{typeof column.zeroCount === "number" && column.zeroCount > 0 ? `; ${column.zeroCount} com valor zero` : ""}{typeof column.emptyStringCount === "number" && column.emptyStringCount > 0 ? `; ${column.emptyStringCount} textos vazios` : ""}.
            </p>)}
          </>
        )}
        {time && !Number.isNaN(time.getTime()) && (
          <p className={styles.sourceTime}>
            <Clock3 size={12} />
            {time.toLocaleString("pt-BR")}
          </p>
        )}
        {result.error && (
          <p className={styles.sourceWarning}>{String(result.error)}</p>
        )}
        {(result.complete === false || result.incomplete === true) && (
          <p className={styles.sourceWarning}>
            Consulta parcial. Não confirma ausência de produtos.
          </p>
        )}
        {item.tool === "project_summary" && (
          <p>
            <strong>{String(result.name || "Projeto")}</strong>
            {typeof result.productCount === "number" &&
              ` · ${result.productCount} produtos no catálogo local`}
          </p>
        )}
        {item.tool === "count_products" && typeof result.total === "number" && (
          <>
            <p>
              <strong>{result.total.toLocaleString("pt-BR")}</strong> cadastros{" "}
              {remote
                ? "no catálogo da conta Bling"
                : "no catálogo local do projeto"}
              .
            </p>
            {typeof result.scope === "string" && <p>{result.scope}</p>}
            {result.statusBreakdown && typeof result.statusBreakdown === "object" && (
              <div aria-label="Contagens por situação, mantendo o mesmo tipo">
                {([
                  ["current", "Últimos incluídos"],
                  ["excluded", "Excluídos"],
                  ["all", "Incluindo excluídos"],
                ] as const).map(([key, label]) => {
                  const count = result.statusBreakdown[key];
                  return (
                    <p key={key}>
                      {label}: {count?.complete === true && typeof count.total === "number"
                        ? count.total.toLocaleString("pt-BR") : "não verificado"}
                    </p>
                  );
                })}
                {result.reconciliation?.consistent === false && (
                  <p className={styles.sourceWarning}>
                    Os recortes não fecham entre si. A causa da diferença não foi confirmada.
                  </p>
                )}
              </div>
            )}
          </>
        )}
        {products.map((product: any, index: number) => (
          <div className={styles.sourceProduct} key={index}>
            <Package size={16} />
            <div>
              <strong>{String(product.name || "Produto")}</strong>
              <p>
                SKU {String(product.sku || "não informado")}
                {product.gtin ? ` · GTIN ${product.gtin}` : ""}
              </p>
              {typeof product.url === "string" &&
                /^\/products\/[a-zA-Z0-9_-]+$/.test(product.url) && (
                  <a href={product.url}>
                    Ver produto <ExternalLink size={11} />
                  </a>
                )}
            </div>
          </div>
        ))}
        {Array.isArray(result.errors) &&
          result.errors.map((error: any, index: number) => (
            <p className={styles.sourceDiagnostic} key={index}>
              {String(error.message || "Erro registrado")}
            </p>
          ))}
        {!products.length &&
          item.tool === "search_products" &&
          result.complete === true && (
            <p>Nenhum produto encontrado nesta consulta.</p>
          )}
        {item.tool === "get_product_errors" &&
          Array.isArray(result.errors) &&
          !result.errors.length && (
            <p>Nenhum erro registrado nesta consulta.</p>
          )}
        {item.tool === "get_comparison_result" &&
          typeof result.processed === "number" && (
            <p>
              {result.processed} de {result.total} linhas verificadas. Abra o
              painel de planilhas para ver o relatório.
            </p>
          )}
      </div>
    </details>
  );
}
export function ChatMessage({ message }: { message: Message }) {
  const [copied, setCopied] = useState(false);
  if (message.role === "user")
    return (
      <article className={styles.userMessage}>
        <span className={styles.srOnly}>Você</span>
        <p>{message.content}</p>
      </article>
    );
  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }
  return (
    <article className={styles.assistantMessage}>
      <div className={styles.messageBody}>
        <AssistantMessageContent content={message.content} />
        <div className={styles.messageActions}>
        <button
          type="button"
          className={styles.copyButton}
          aria-label={copied ? "Resposta copiada" : "Copiar resposta"}
          title="Copiar resposta"
          onClick={copy}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span className={copied ? undefined : styles.srOnly}>{copied ? "Copiado" : "Copiar"}</span>
        </button>
        {Array.isArray(message.evidence) && message.evidence.length > 0 && (
          <details className={styles.answerDetails} aria-label="Detalhes da resposta">
            <summary>Detalhes <ChevronDown size={12} aria-hidden="true" /></summary>
            <div className={styles.sources}>
              {message.evidence.map((item, index) => <Source key={index} item={item} />)}
            </div>
          </details>
        )}
        </div>
      </div>
    </article>
  );
}
