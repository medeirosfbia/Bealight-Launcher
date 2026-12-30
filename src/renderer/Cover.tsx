const RESIZABLE_HOST = 'cdn1.epicgames.com';

// As artes da Epic têm até 2560 px. Reduzi-las tanto no navegador deixa a imagem
// serrilhada, então pedimos ao CDN a largura mais próxima da exibida.
export function resizedCoverUrl(url: string, width: number): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== RESIZABLE_HOST) {
    return null;
  }
  parsed.searchParams.set('w', String(width));
  parsed.searchParams.set('resize', '1');
  parsed.searchParams.set('quality', 'high');
  return parsed.href;
}

interface CoverProps {
  url: string | null;
  label?: string;
  widths: number[];
  sizes: string;
  className?: string;
}

export function Cover({ url, label = 'Sem capa', widths, sizes, className = '' }: CoverProps) {
  if (!url) {
    return <div className={`${className} cover-placeholder`.trim()}>{label}</div>;
  }
  const sources = widths.flatMap((width) => {
    const resized = resizedCoverUrl(url, width);
    return resized ? [`${resized} ${width}w`] : [];
  });
  return (
    <img
      className={className || undefined}
      sizes={sizes}
      srcSet={sources.length > 0 ? sources.join(', ') : undefined}
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
    />
  );
}
