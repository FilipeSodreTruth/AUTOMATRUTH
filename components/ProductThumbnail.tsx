"use client";

import { useEffect, useRef, useState, type ImgHTMLAttributes } from "react";
import { thumbnailQueue } from "@/lib/thumbnail-queue";

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet"> & { src?: string };

export function ProductThumbnail(props: Props) {
  // Reinicia observação e estado ao trocar a fonte, inclusive em filtros e
  // paginação. O cleanup cancela a carga da fonte anterior.
  return <ThumbnailImage key={props.src || "empty"} {...props} />;
}

function ThumbnailImage({ src, onLoad, onError, ...props }: Props) {
  const imageRef = useRef<HTMLImageElement>(null);
  const release = useRef<(() => void) | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src || !imageRef.current) return;
    let cancel: (() => void) | undefined;
    let started = false;
    let observer: IntersectionObserver | undefined;
    const request = () => {
      if (cancel || started) return;
      cancel = thumbnailQueue.enqueue((done) => {
        started = true;
        observer?.disconnect();
        release.current = done;
        setReady(true);
      });
    };
    if (typeof IntersectionObserver === "undefined") request();
    else {
      observer = new IntersectionObserver((entries) => {
        if (entries[entries.length - 1]?.isIntersecting) request();
        else if (!started) {
          cancel?.();
          cancel = undefined;
        }
      }, { rootMargin: "100px" });
      observer.observe(imageRef.current);
    }
    return () => {
      observer?.disconnect();
      cancel?.();
      release.current = null;
    };
  }, [src]);

  function finish() {
    release.current?.();
    release.current = null;
  }

  if (failed) {
    return <span className={`inline-block ${props.className || ""}`} style={props.style} title="Miniatura indisponível" aria-hidden="true" />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} ref={imageRef} src={ready ? src : undefined} loading="eager" decoding="async"
    onLoad={(event) => { finish(); onLoad?.(event); }}
    onError={(event) => { finish(); setFailed(true); onError?.(event); }} />;
}
