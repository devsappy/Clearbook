"use client";

import { gsap } from "gsap";
import React, { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

export const DEFAULT_CROWD_SPRITE =
  "https://cdn.21st.dev/assets/localized/abdb8990a7bef8c2f5af3e45f0a3c969c4b0603fba8be92e81347de4ea4e1ed7.png";

export interface CrowdCanvasProps {
  src?: string;
  rows?: number;
  cols?: number;
  className?: string;
}

interface Stage {
  width: number;
  height: number;
}

interface WalkBounds {
  startX: number;
  startY: number;
  endX: number;
}

interface Peep {
  image: HTMLImageElement;
  rect: [number, number, number, number];
  width: number;
  height: number;
  x: number;
  y: number;
  anchorY: number;
  scaleX: number;
  walk: gsap.core.Timeline | null;
  setRect: (rect: [number, number, number, number]) => void;
  render: (ctx: CanvasRenderingContext2D) => void;
}

const CrowdCanvas = ({
  src = DEFAULT_CROWD_SPRITE,
  rows = 15,
  cols = 7,
  className,
}: CrowdCanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const randomRange = (min: number, max: number) =>
      min + Math.random() * (max - min);
    const randomIndex = <T,>(array: T[]) => randomRange(0, array.length) | 0;
    const removeFromArray = <T,>(array: T[], i: number): T =>
      array.splice(i, 1)[0];
    const removeItemFromArray = <T,>(array: T[], item: T) => {
      const idx = array.indexOf(item);
      if (idx >= 0) removeFromArray(array, idx);
    };
    const removeRandomFromArray = <T,>(array: T[]): T =>
      removeFromArray(array, randomIndex(array));

    const resetPeep = ({ stage, peep }: { stage: Stage; peep: Peep }): WalkBounds => {
      const direction = Math.random() > 0.5 ? 1 : -1;
      const offsetRange = Math.max(80, Math.min(250, stage.height * 0.72));
      const offsetY = Math.min(100, stage.height * 0.25) - offsetRange * gsap.parseEase("power2.in")(Math.random());
      const startY = stage.height - peep.height + offsetY;
      let startX: number;
      let endX: number;

      if (direction === 1) {
        startX = -peep.width;
        endX = stage.width;
        peep.scaleX = 1;
      } else {
        startX = stage.width + peep.width;
        endX = 0;
        peep.scaleX = -1;
      }

      peep.x = startX;
      peep.y = startY;
      peep.anchorY = startY;

      return { startX, startY, endX };
    };

    const normalWalk = ({ peep, props }: { peep: Peep; props: WalkBounds }) => {
      const { startY, endX } = props;
      const xDuration = 10;
      const yDuration = 0.25;

      const tl = gsap.timeline();
      tl.timeScale(randomRange(0.5, 1.5));
      tl.to(
        peep,
        {
          duration: xDuration,
          x: endX,
          ease: "none",
        },
        0
      );
      tl.to(
        peep,
        {
          duration: yDuration,
          repeat: xDuration / yDuration,
          yoyo: true,
          y: startY - 10,
        },
        0
      );

      return tl;
    };

    const createPeep = ({
      image,
      rect,
    }: {
      image: HTMLImageElement;
      rect: [number, number, number, number];
    }): Peep => {
      const peep: Peep = {
        image,
        rect,
        width: rect[2],
        height: rect[3],
        x: 0,
        y: 0,
        anchorY: 0,
        scaleX: 1,
        walk: null,
        setRect: (nextRect) => {
          peep.rect = nextRect;
          peep.width = nextRect[2];
          peep.height = nextRect[3];
        },
        render: (context) => {
          context.save();
          context.translate(peep.x, peep.y);
          context.scale(peep.scaleX, 1);
          context.drawImage(
            peep.image,
            peep.rect[0],
            peep.rect[1],
            peep.rect[2],
            peep.rect[3],
            0,
            0,
            peep.width,
            peep.height
          );
          context.restore();
        },
      };
      peep.setRect(rect);
      return peep;
    };

    const img = document.createElement("img");
    const stage: Stage = { width: 0, height: 0 };
    const allPeeps: Peep[] = [];
    const availablePeeps: Peep[] = [];
    const crowd: Peep[] = [];
    let initialized = false;

    const createPeeps = () => {
      const { naturalWidth: width, naturalHeight: height } = img;
      if (!width || !height) return;
      const mobileScale = canvas.clientWidth > 0 && canvas.clientWidth < 600
        ? Math.max(0.55, canvas.clientWidth / 600)
        : 1;
      const total = rows * cols;
      const rectWidth = width / rows;
      const rectHeight = height / cols;

      allPeeps.length = 0;
      for (let i = 0; i < total; i++) {
        const peep = createPeep({
          image: img,
          rect: [
            (i % rows) * rectWidth,
            ((i / rows) | 0) * rectHeight,
            rectWidth,
            rectHeight,
          ],
        });
        peep.width = rectWidth * mobileScale;
        peep.height = rectHeight * mobileScale;
        allPeeps.push(peep);
      }
    };

    const removePeepFromCrowd = (peep: Peep) => {
      removeItemFromArray(crowd, peep);
      availablePeeps.push(peep);
    };

    const addPeepToCrowd = (): Peep => {
      const peep = removeRandomFromArray(availablePeeps);
      const walk = normalWalk({
        peep,
        props: resetPeep({ peep, stage }),
      }).eventCallback("onComplete", () => {
        removePeepFromCrowd(peep);
        if (availablePeeps.length > 0 && stage.width > 0) {
          addPeepToCrowd();
        }
      });

      peep.walk = walk;
      crowd.push(peep);
      crowd.sort((a, b) => a.anchorY - b.anchorY);
      return peep;
    };

    const initCrowd = () => {
      if (stage.width <= 0 || stage.height <= 0) return;
      while (availablePeeps.length) {
        addPeepToCrowd().walk?.progress(Math.random());
      }
    };

    const render = () => {
      if (!canvas || stage.width <= 0 || stage.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.scale(dpr, dpr);
      for (const peep of crowd) {
        peep.render(ctx);
      }
      ctx.restore();
    };

    const resize = () => {
      if (!canvas || !initialized) return;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w <= 0 || h <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      stage.width = w;
      stage.height = h;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);

      const mobileScale = w < 600 ? Math.max(0.55, w / 600) : 1;
      for (const peep of allPeeps) {
        peep.width = peep.rect[2] * mobileScale;
        peep.height = peep.rect[3] * mobileScale;
      }

      for (const peep of crowd) {
        peep.walk?.kill();
      }
      crowd.length = 0;
      availablePeeps.length = 0;
      availablePeeps.push(...allPeeps);
      initCrowd();
    };

    const init = () => {
      if (initialized) return;
      initialized = true;
      createPeeps();
      resize();
      gsap.ticker.add(render);
    };

    img.onload = init;
    img.src = src;
    if (img.complete && img.naturalWidth > 0) {
      init();
    }

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => resize())
        : null;
    ro?.observe(canvas);
    window.addEventListener("resize", resize);

    return () => {
      window.removeEventListener("resize", resize);
      ro?.disconnect();
      gsap.ticker.remove(render);
      for (const peep of crowd) {
        peep.walk?.kill();
      }
      crowd.length = 0;
      availablePeeps.length = 0;
      allPeeps.length = 0;
    };
  }, [src, rows, cols]);

  return (
    <canvas
      ref={canvasRef}
      className={cn("absolute bottom-0 h-[90vh] w-full pointer-events-none", className)}
    />
  );
};

const Skiper39 = ({
  src = DEFAULT_CROWD_SPRITE,
  rows = 15,
  cols = 7,
  label = "Crowd Canvas",
  className,
}: {
  src?: string;
  rows?: number;
  cols?: number;
  label?: string;
  className?: string;
}) => {
  return (
    <div className={cn("relative h-full w-full overflow-hidden bg-white text-black dark:bg-[#111712] dark:text-foreground", className)}>
      {label && (
        <div className="top-16 sm:top-20 absolute left-1/2 z-10 grid -translate-x-1/2 content-start justify-items-center gap-6 text-center">
          <span className="relative max-w-[14ch] text-xs font-medium uppercase tracking-widest leading-tight opacity-50 after:absolute after:left-1/2 after:top-full after:h-16 after:w-px after:bg-gradient-to-b after:from-transparent after:to-current after:content-['']">
            {label}
          </span>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 h-full w-full">
        <CrowdCanvas src={src} rows={rows} cols={cols} className="h-[85%] w-full" />
      </div>
    </div>
  );
};

export { CrowdCanvas, Skiper39 };
export default Skiper39;

/**
 * Skiper 39 Canvas_Landing_004 — React + Canvas
 * Inspired by and adapted from https://codepen.io/zadvorsky/pen/xxwbBQV
 * illustration by https://www.openpeeps.com/
 * We respect the original creators. This is an inspired rebuild with our own taste and does not claim any ownership.
 * These animations aren't associated with the codepen.io . They're independent recreations meant to study interaction design
 */
