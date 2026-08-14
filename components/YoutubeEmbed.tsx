// Player do YouTube embutido (modo youtube-nocookie, sem cookie de terceiro
// ate o usuario interagir). Usado nas abas que tem um video tutorial fixo.
export function YoutubeEmbed({ videoId, title }: { videoId: string; title: string }) {
  return (
    <div
      className="overflow-hidden rounded-card border"
      style={{ borderColor: "var(--line)" }}
    >
      <div className="border-b px-4 py-2.5 text-sm font-medium" style={{ borderColor: "var(--line)", color: "var(--ink)" }}>
        Vídeo tutorial
      </div>
      <div className="aspect-video w-full">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${videoId}`}
          title={title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="h-full w-full"
        />
      </div>
    </div>
  );
}
