import { useEffect, useRef } from 'react';

interface SparkTrailDot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

/**
 * Lightweight golden cursor-following ambient glow + pre-rendered sprite sparkle dust.
 * Only animates the 2D trail canvas when sparkles exist so idle frames cost zero CPU/GPU.
 */
export function GoldenCursor() {
  const glowRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const isFinePointer = window.matchMedia?.('(pointer: fine)').matches;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!isFinePointer || reduced) return;

    const glowEl = glowRef.current;
    const canvas = canvasRef.current;
    if (!glowEl || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Pre-render one tiny golden glow sprite once (no per-frame createRadialGradient allocations)
    const sprite = document.createElement('canvas');
    sprite.width = 24;
    sprite.height = 24;
    const sCtx = sprite.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(12, 12, 0, 12, 12, 12);
      grad.addColorStop(0, 'rgba(255, 248, 214, 0.95)');
      grad.addColorStop(0.4, 'rgba(235, 190, 74, 0.5)');
      grad.addColorStop(1, 'rgba(212, 175, 55, 0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 24, 24);
    }

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    let targetX = window.innerWidth / 2;
    let targetY = window.innerHeight / 2;
    let curX = targetX;
    let curY = targetY;
    let lastX = targetX;
    let lastY = targetY;
    let visible = false;
    let raf = 0;
    let running = false;
    let lastTime = performance.now();
    const sparks: SparkTrailDot[] = [];

    const tick = () => {
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const lerp = 1 - Math.exp(-12 * dt);
      curX += (targetX - curX) * lerp;
      curY += (targetY - curY) * lerp;
      glowEl.style.transform = `translate3d(${curX - 130}px, ${curY - 130}px, 0)`;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life += dt;
        if (s.life >= s.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 26 * dt;
        const t = 1 - s.life / s.maxLife;
        const d = s.size * t * 5;
        ctx.globalAlpha = t;
        ctx.drawImage(sprite, s.x - d * 0.5, s.y - d * 0.5, d, d);
      }
      ctx.globalAlpha = 1;

      const distRemaining = Math.hypot(targetX - curX, targetY - curY);
      if (sparks.length > 0 || distRemaining > 0.6) {
        raf = requestAnimationFrame(tick);
      } else {
        running = false;
      }
    };

    const ensureLoop = () => {
      if (!running) {
        running = true;
        lastTime = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };

    const onMove = (e: PointerEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      if (!visible) {
        visible = true;
        glowEl.style.opacity = '1';
      }
      const dist = Math.hypot(targetX - lastX, targetY - lastY);
      if (dist > 14 && sparks.length < 28) {
        sparks.push({
          x: targetX + (Math.random() - 0.5) * 6,
          y: targetY + (Math.random() - 0.5) * 6,
          vx: (Math.random() - 0.5) * 24,
          vy: (Math.random() - 0.5) * 20 - 12,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.25,
          size: 1.5 + Math.random() * 1.6,
        });
        lastX = targetX;
        lastY = targetY;
      }
      ensureLoop();
    };

    const onLeave = () => {
      visible = false;
      glowEl.style.opacity = '0';
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <>
      <div
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none fixed left-0 top-0 z-20 h-[260px] w-[260px] rounded-full opacity-0 transition-opacity duration-300"
        style={{
          background:
            'radial-gradient(circle, rgba(245, 208, 102, 0.13) 0%, rgba(212, 175, 55, 0.04) 40%, rgba(212, 175, 55, 0) 70%)',
          willChange: 'transform',
        }}
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-20"
      />
    </>
  );
}
