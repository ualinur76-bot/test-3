/** Картинки фотостока приходят в нужном размере и формате (AVIF/WebP) с CDN, загруженные файлы уже сжаты сервером */
export function Img({ src, alt, sizes = '100vw', ratio, eager, className }: { src: string | null; alt: string; sizes?: string; ratio?: number; eager?: boolean; className?: string }) {
  if (!src) return <div className={`img-empty ${className ?? ''}`} role="img" aria-label={alt} />;
  const stock = /^https:\/\/images\.(unsplash|pexels)\.com/.test(src);
  const u = (w: number) => `${src}?auto=format&fit=crop&q=70&w=${w}${ratio ? `&h=${Math.round(w / ratio)}` : ''}`;
  return <img className={className} src={stock ? u(800) : src} srcSet={stock ? [240, 400, 640, 960, 1440, 2000].map((w) => `${u(w)} ${w}w`).join(', ') : undefined} sizes={stock ? sizes : undefined} alt={alt} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} decoding="async" />;
}
