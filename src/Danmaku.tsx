import { memo, useEffect, useRef, useState } from 'react';
import type { Settings, Snapshot, Comment } from './types';
import { commentFontSize, makePlan, pinDurationMs, visibleRange } from './plan';
import { getEmoteImage, parseSegments, removeEmoteListener, type Segment } from './emotes';
import { APP_FONT_FAMILY, danmakuEffects } from './theme';
import { PlaybackClock } from './playbackClock';

type SpriteLine = { segs: Segment[]; widths: number[]; width: number };
type Sprite = {
  pageCount: number;
  pageIndex: number;
  lines: SpriteLine[];
  lineHeight: number;
  font: string;
  badgeFont: string;
  fontSize: number;
  height: number;
  emoteSize: number;
  effect: 'high' | 'top' | null;
  badge: string;
  width: number;
  tiles: Map<number, HTMLCanvasElement>;
  invalidate: () => void;
};

export const Danmaku = memo(function Danmaku({
  snapshot,
  settings,
}: {
  snapshot: Snapshot | null;
  settings: Settings;
}) {
  const textColor = danmakuEffects.textColor;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clock = useRef(new PlaybackClock());
  const playing = snapshot?.nowPlaying?.isPlaying ?? false;
  const playingRef = useRef(playing);
  const opacity = useRef(settings.opacity);
  opacity.current = settings.opacity;
  const commentsRef = useRef<Comment[]>(snapshot?.comments || []);
  commentsRef.current = snapshot?.comments || [];
  const wake = useRef<(() => void) | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const width = size.width;
  const height = size.height;

  useEffect(() => {
    clock.current.update(snapshot, performance.now(), Date.now());
    wake.current?.();
  }, [snapshot]);

  useEffect(() => {
    playingRef.current = playing;
    wake.current?.();
  }, [playing]);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = entry.contentRect.width;
      const nextHeight = entry.contentRect.height;
      setSize((previous) =>
        previous.width === nextWidth && previous.height === nextHeight
          ? previous
          : { width: nextWidth, height: nextHeight },
      );
    });
    observer.observe(canvasRef.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    if (!width || !height) return;
    const drawingContext = canvas.getContext('2d');
    if (!drawingContext) return;
    const context = drawingContext;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.scale(dpr, dpr);
    const duration = snapshot?.nowPlaying?.duration || snapshot?.song?.duration || 240000;
    const { list, lanes, spacing, crossing, pinned } = makePlan(
      commentsRef.current,
      duration,
      height,
      {
        ...settings,
        fontSize: settings.fontSize,
        commentLimit: settings.commentLimit,
        pinLongComments: settings.pinLongComments,
      },
      width,
    );
    // Dense screens need many cached tiles; bound their resolution and memory.
    const concurrent = (list.length * crossing) / Math.max(1, duration);
    const rasterScale = Math.min(dpr, 2, Math.max(1, Math.sqrt(160 / Math.max(1, concurrent))));
    const tileWidth = 512;
    const padding = 8;
    // Rasterize only visible text tiles, once; long comments do not allocate giant canvases.
    const sprites = new Map<number, Sprite>();
    const pinnedSprites = new Map<number, Sprite>();

    /** 驻留弹幕按可用宽度折行，保留完整评论。 */
    function wrapLines(segs: Segment[], widths: number[], maxWidth: number): SpriteLine[] {
      const lines: SpriteLine[] = [{ segs: [], widths: [], width: 0 }];
      const newLine = () => {
        const line: SpriteLine = { segs: [], widths: [], width: 0 };
        lines.push(line);
        return line;
      };
      const push = (line: SpriteLine, seg: Segment, segWidth: number) => {
        line.segs.push(seg);
        line.widths.push(segWidth);
        line.width += segWidth;
      };
      for (const [index, seg] of segs.entries()) {
        let line = lines[lines.length - 1];
        if (seg.type === 'text') {
          let text = '';
          let measured = 0;
          for (const character of Array.from(seg.text)) {
            const nextWidth = context.measureText(text + character).width;
            if (line.width + nextWidth > maxWidth && (line.width > 0 || text)) {
              if (text) push(line, { type: 'text', text }, measured);
              line = newLine();
              text = character;
              measured = context.measureText(character).width;
            } else {
              text += character;
              measured = nextWidth;
            }
          }
          if (text) push(line, { type: 'text', text }, measured);
        } else {
          const segWidth = widths[index];
          if (line.width > 0 && line.width + segWidth > maxWidth) line = newLine();
          push(line, seg, segWidth);
        }
      }
      return lines;
    }

    function makeSprite(comment: Comment, maxWidth?: number, pageIndex = 0): Sprite {
      const fontSize = commentFontSize(settings.fontSize, comment.occurrences);
      const lineHeight = Math.round(fontSize * 1.3);
      const font = `500 ${fontSize}px ${APP_FONT_FAMILY}`;
      const badgeFont = `600 ${Math.round(fontSize * 0.65)}px ${APP_FONT_FAMILY}`;
      const emoteSize = Math.round(fontSize * 1.5);
      context.font = font;
      const label = comment.content.replaceAll('\n', ' ');
      const badge = [
        comment.liked_count > 0 ? `♥${comment.liked_count}` : '',
        (comment.occurrences || 1) > 1 ? `×${comment.occurrences}` : '',
      ]
        .filter(Boolean)
        .join('  ');
      const segs = parseSegments(label);
      const widths = segs.map((seg) => (seg.type === 'text' ? context.measureText(seg.text).width : emoteSize));
      let textWidth = 0;
      for (const w of widths) textWidth += w;
      context.font = badgeFont;
      const measuredBadge = badge ? context.measureText(badge).width : 0;
      context.font = font;
      const badgeWidth = badge ? fontSize * 0.25 + measuredBadge : 0;
      const allLines =
        maxWidth != null && textWidth + badgeWidth > maxWidth
          ? wrapLines(segs, widths, Math.max(1, maxWidth - badgeWidth))
          : [{ segs, widths, width: textWidth }];
      const rowsPerPage =
        maxWidth == null ? allLines.length : Math.max(1, Math.floor((height / 2 - padding * 2 - 8) / lineHeight));
      const pageCount = Math.ceil(allLines.length / rowsPerPage);
      const lines = allLines.slice(pageIndex * rowsPerPage, (pageIndex + 1) * rowsPerPage);
      const hasBadge = pageIndex === pageCount - 1;
      let maxLineWidth = 0;
      for (let i = 0; i < lines.length; i++) {
        const w = lines[i].width + (hasBadge && i === lines.length - 1 ? badgeWidth : 0);
        if (w > maxLineWidth) maxLineWidth = w;
      }
      const spriteWidth = Math.ceil(maxLineWidth);
      const effect =
        comment.liked_count >= danmakuEffects.top.minLikes
          ? 'top'
          : comment.liked_count >= danmakuEffects.high.minLikes
            ? 'high'
            : null;
      const tiles = new Map<number, HTMLCanvasElement>();
      // An arriving emote only invalidates the comment that uses it.
      const invalidate = () => tiles.clear();
      return {
        pageCount,
        pageIndex,
        lines,
        lineHeight,
        font,
        badgeFont,
        fontSize,
        height: lines.length * lineHeight + padding * 2,
        emoteSize,
        effect,
        badge: hasBadge ? badge : '',
        width: spriteWidth,
        tiles,
        invalidate,
      };
    }

    function spriteFor(index: number) {
      let sprite = sprites.get(index);
      if (!sprite) {
        sprite = makeSprite(list[index]);
        sprites.set(index, sprite);
      }
      return sprite;
    }

    // 长评驻留队列：预先计算入场时间与驻留时长，避免 60fps 帧循环内重复切分字符
    const pinList = pinned.list;
    const pinEnters = new Array<number>(pinList.length);
    const pinDurations = new Array<number>(pinList.length);
    {
      let acc = 0;
      for (let i = 0; i < pinList.length; i++) {
        const dwell = pinDurationMs(pinList[i].content);
        pinEnters[i] = acc;
        pinDurations[i] = dwell;
        acc += dwell;
      }
    }

    function pinnedSpriteFor(index: number, elapsed: number, dwell: number) {
      let sprite = pinnedSprites.get(index);
      if (!sprite) {
        sprite = makeSprite(pinList[index], width - 24);
        pinnedSprites.set(index, sprite);
      }
      const page = Math.min(sprite.pageCount - 1, Math.floor((elapsed / dwell) * sprite.pageCount));
      if (sprite.pageIndex !== page) {
        removeEmoteListener(sprite.invalidate);
        sprite = makeSprite(pinList[index], width - 24, page);
        pinnedSprites.set(index, sprite);
      }
      return sprite;
    }

    function activePinned(position: number): number {
      let lo = 0;
      let hi = pinEnters.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (pinEnters[mid] <= position) {
          found = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      if (found < 0) return -1;
      return position - pinEnters[found] < pinDurations[found] ? found : -1;
    }

    function tileFor(sprite: Sprite, tile: number) {
      const { font, badgeFont, fontSize, lineHeight, emoteSize, lines } = sprite;
      let image = sprite.tiles.get(tile);
      if (!image) {
        image = document.createElement('canvas');
        image.width = Math.ceil((tileWidth + padding * 2) * rasterScale);
        image.height = Math.ceil(sprite.height * rasterScale);
        const ink = image.getContext('2d')!;
        ink.scale(rasterScale, rasterScale);
        ink.font = font;
        ink.textBaseline = 'middle';
        if (sprite.effect) ink.fillStyle = textColor;
        lines.forEach((line, lineIndex) => {
          const y = padding + lineHeight * (lineIndex + 0.5);
          const left = padding - tile * tileWidth;
          if (sprite.effect) {
            // Anchor the gradient to each whole line, so tile boundaries remain seamless.
            // Stretch the gradient to at least ~8em and center the line in it: short
            // comments sample the light mid band instead of flashing all three stops.
            const span = Math.max(line.width, fontSize * 8);
            const gradientStart = left - (span - line.width) / 2;
            const gradient = ink.createLinearGradient(gradientStart, 0, gradientStart + span, 0);
            const colors = danmakuEffects[sprite.effect].colors;
            colors.forEach((color, index) => gradient.addColorStop(index / (colors.length - 1), color));
            ink.fillStyle = gradient;
          } else ink.fillStyle = textColor;
          let cursor = padding - tile * tileWidth;
          for (const [index, seg] of line.segs.entries()) {
            const segWidth = line.widths[index];
            if (cursor + segWidth >= 0 && cursor <= tileWidth + padding * 2) {
              if (seg.type === 'text') {
                ink.save();
                if (sprite.effect === 'top') {
                  ink.shadowColor = danmakuEffects.top.colors[0];
                  ink.shadowBlur = Math.min(9, fontSize * 0.3) * rasterScale;
                } else if (sprite.effect === 'high') {
                  ink.shadowColor = danmakuEffects.high.colors[0];
                  ink.shadowBlur = Math.min(5, fontSize * 0.16) * rasterScale;
                } else {
                  ink.shadowColor = 'rgba(185, 202, 222, 0.26)';
                  ink.shadowBlur = 2.5 * rasterScale;
                }
                ink.fillText(seg.text, cursor, y);
                ink.restore();
              } else {
                const img = getEmoteImage(seg.url, sprite.invalidate);
                if (img) ink.drawImage(img, cursor, y - emoteSize / 2, emoteSize, emoteSize);
                else {
                  ink.save();
                  ink.beginPath();
                  ink.rect(cursor, 0, emoteSize, sprite.height);
                  ink.clip();
                  ink.fillText(`[${seg.name}]`, cursor, y);
                  ink.restore();
                }
              }
            }
            cursor += segWidth;
          }
          if (lineIndex === lines.length - 1 && sprite.badge) {
            ink.font = badgeFont;
            ink.fillStyle = textColor;
            ink.fillText(sprite.badge, cursor + fontSize * 0.25, y - fontSize * 0.55);
            ink.font = font;
          }
        });
        sprite.tiles.set(tile, image);
      }
      return image;
    }

    function drawSprite(sprite: Sprite, x: number, y: number) {
      const first = Math.max(0, Math.floor(-x / tileWidth));
      const last = Math.min(Math.floor(sprite.width / tileWidth), Math.floor((width - x) / tileWidth));
      for (const tile of sprite.tiles.keys()) if (tile < first || tile > last) sprite.tiles.delete(tile);
      for (let tile = first; tile <= last; tile++) {
        const image = tileFor(sprite, tile);
        context.drawImage(
          image,
          padding * rasterScale,
          0,
          tileWidth * rasterScale,
          image.height,
          x + tile * tileWidth,
          y,
          tileWidth,
          sprite.height,
        );
      }
    }

    let animation = 0;
    function draw(frameTime: number) {
      animation = 0;
      context.clearRect(0, 0, width, height);
      if (playingRef.current && !document.hidden) {
        const position = clock.current.position(frameTime);
        if (list.length) {
          const [start, end] = visibleRange(position, crossing, spacing, list.length);
          context.globalAlpha = opacity.current;
          for (const [index, sprite] of sprites) {
            if (index < start || index > end) {
              removeEmoteListener(sprite.invalidate);
              sprites.delete(index);
            }
          }
          for (let i = start; i <= end; i++) {
            const sprite = spriteFor(i);
            const progress = (position - i * spacing) / crossing;
            const x = width - (width + sprite.width) * progress;
            const y = (((i % lanes) + 0.5) * height) / lanes - sprite.height / 2;
            drawSprite(sprite, x, y);
          }
        }
        // 长评驻留：顶部/底部交替居中（避开中央正在显示的歌词），淡入停留淡出，逐条接续
        const pinIndex = activePinned(position);
        if (pinIndex >= 0) {
          const elapsed = position - pinEnters[pinIndex];
          const dwell = pinDurations[pinIndex];
          const fade = Math.max(0, Math.min(1, elapsed / 400, (dwell - elapsed) / 400));
          for (const [index, sprite] of pinnedSprites) {
            if (index < pinIndex - 1 || index > pinIndex + 2) {
              removeEmoteListener(sprite.invalidate);
              pinnedSprites.delete(index);
            }
          }
          const sprite = pinnedSpriteFor(pinIndex, elapsed, dwell);
          const y = pinIndex % 2 === 0 ? 4 : height - sprite.height - 4;
          context.globalAlpha = fade * opacity.current;
          drawSprite(sprite, (width - sprite.width) / 2, y);
        }
      }
      if (playingRef.current && (list.length || pinList.length) && !document.hidden) {
        animation = requestAnimationFrame(draw);
      }
    }

    function resume() {
      // Polling updates the clock without interrupting the vsync frame already queued.
      if (document.hidden) {
        cancelAnimationFrame(animation);
        animation = 0;
      } else if (!animation) {
        animation = requestAnimationFrame(draw);
      }
    }

    wake.current = resume;
    document.addEventListener('visibilitychange', resume);
    resume();
    return () => {
      cancelAnimationFrame(animation);
      for (const sprite of sprites.values()) removeEmoteListener(sprite.invalidate);
      for (const sprite of pinnedSprites.values()) removeEmoteListener(sprite.invalidate);
      wake.current = null;
      document.removeEventListener('visibilitychange', resume);
    };
  }, [
    width,
    height,
    snapshot?.revision,
    snapshot?.nowPlaying?.duration,
    snapshot?.song?.duration,
    settings.fontSize,
    settings.commentLimit,
    settings.pinLongComments,
    textColor,
  ]);

  return (
    <canvas ref={canvasRef} aria-label="实时弹幕" className="pointer-events-none absolute inset-0 block size-full" />
  );
});
