import { clientEntry, css, type Handle } from "remix/component";
import { PresetGlow } from "./components/preset-glow.tsx";
import { LandingNav } from "./components/landing-nav.tsx";
import { ScrollLogo } from "./components/scroll-logo.tsx";
import { SectionNav } from "./components/section-nav.tsx";
import { PackageLogos } from "./components/package-logos.tsx";
import { listenForKonamiCode } from "./konami-code.ts";
import { breakpointMedia } from "../../../ui/public/theme.ts";
import { loadModelPoints, type ModelData } from "./engine/model-loader.ts";
import { presets } from "./engine/presets.ts";
import { landingScroll } from "./landing-scroll.ts";
import { colors } from "./styles/tokens.ts";
import { initReducedMotion, reducedMotion } from "./utils/reduced-motion.ts";

const appStyles = css({
  display: "contents",
});

const topFadeGradientStyles = css({
  position: "fixed",
  top: "0",
  left: "0",
  right: "0",
  height: "min(24vh, 180px)",
  zIndex: "21",
  pointerEvents: "none",
  background: `linear-gradient(to bottom, ${colors.bg} 0%, rgba(0, 0, 0, 0.48) 32%, rgba(0, 0, 0, 0.08) 68%, transparent 92%, transparent 100%)`,
  [breakpointMedia.lg]: {
    height: "min(42vh, 360px)",
    background: `linear-gradient(to bottom, ${colors.bg} 0%, rgba(0, 0, 0, 0.65) 38%, rgba(0, 0, 0, 0.12) 72%, transparent 92%, transparent 100%)`,
  },
});

const BRAND_CYCLE_TICK_MS = 100;
const PARTICLE_IDLE_TIMEOUT_MS = 300;

type ParticleCanvasComponent =
  typeof import("./components/particle-canvas.tsx").ParticleCanvas;

function scheduleParticleLoad(callback: () => void, signal: AbortSignal) {
  if (typeof window.requestIdleCallback === "function") {
    const idleId = window.requestIdleCallback(callback, {
      timeout: PARTICLE_IDLE_TIMEOUT_MS,
    });
    signal.addEventListener("abort", () => window.cancelIdleCallback(idleId), {
      once: true,
    });
    return;
  }

  const timerId = setTimeout(callback, 0);
  signal.addEventListener("abort", () => clearTimeout(timerId), { once: true });
}

export let RemixLandingEnhancements = clientEntry(
  import.meta.url,
  function RemixLandingEnhancements(handle: Handle) {
    let isHydrated = false;
    let brandMode = false;
    const modelData: (ModelData | undefined)[] = presets.map(() => undefined);
    const modelLoads = {
      pendingUrls: new Set<string>(),
      failedUrls: new Set<string>(),
    };
    let ParticleCanvas: ParticleCanvasComponent | null = null;
    let particleCanvasLoad: Promise<void> | null = null;
    const morphValueRef = { current: 0 };
    const scrollYRef = { current: 0 };
    const activeIndexRef = { current: 0 };
    const interactionPausedRef = { current: false };
    const eagerModelIndexes = presets
      .map((preset, index) => (preset.preloadEager ? index : -1))
      .filter((index) => index >= 0);

    function assignModelData(url: string, data: ModelData) {
      presets.forEach((preset, index) => {
        if (preset.modelUrl === url) {
          modelData[index] = data;
        }
      });
    }

    async function requestModel(index: number) {
      const preset = presets[index];
      const url = preset?.modelUrl;

      if (
        !url ||
        modelData[index] !== undefined ||
        modelLoads.pendingUrls.has(url) ||
        modelLoads.failedUrls.has(url)
      ) {
        return;
      }

      modelLoads.pendingUrls.add(url);

      try {
        const data = await loadModelPoints(url);
        if (handle.signal.aborted) return;
        assignModelData(url, data);
      } catch (error) {
        modelLoads.failedUrls.add(url);
        console.error(error);
      } finally {
        modelLoads.pendingUrls.delete(url);
        if (!handle.signal.aborted) handle.update();
      }
    }

    function requestNearbyModels() {
      for (const index of eagerModelIndexes) {
        void requestModel(index);
      }

      presets.forEach((preset, index) => {
        if (!preset.modelUrl) return;
        if (Math.abs(landingScroll.state.morphValue - index) < 1.1) {
          void requestModel(index);
        }
      });
    }

    function syncToScroll() {
      const { activeIndex, morphValue, scrollY } = landingScroll.state;
      const viewportCenterX = window.innerWidth / 2;
      const viewportCenterY = window.innerHeight / 2;
      interactionPausedRef.current = Array.from(
        document.querySelectorAll<HTMLElement>("[data-home-card]"),
      ).some((card) => {
        const rect = card.getBoundingClientRect();
        return (
          rect.left <= viewportCenterX &&
          rect.right >= viewportCenterX &&
          rect.top <= viewportCenterY &&
          rect.bottom >= viewportCenterY
        );
      });
      morphValueRef.current = morphValue;
      scrollYRef.current = scrollY;
      activeIndexRef.current = activeIndex;
      requestNearbyModels();
    }

    function loadParticleCanvas() {
      particleCanvasLoad ??= import("./components/particle-canvas.tsx")
        .then((module) => {
          if (!handle.signal.aborted) ParticleCanvas = module.ParticleCanvas;
        })
        .catch((error: unknown) => {
          console.error(error);
        });
      return particleCanvasLoad;
    }

    function markParticleCanvasFailed(error: unknown) {
      console.error(error);
    }

    // Advance the paused CSS animation at 10Hz instead of display refresh.
    function startBrandCycle() {
      const start = performance.now();
      const interval = setInterval(() => {
        if (document.hidden || reducedMotion.current) return;
        const elapsedS = (performance.now() - start) / 1000;
        document.documentElement.style.animationDelay = `-${elapsedS.toFixed(2)}s`;
      }, BRAND_CYCLE_TICK_MS);
      handle.signal.addEventListener("abort", () => {
        clearInterval(interval);
        document.documentElement.style.animationDelay = "";
      });
    }

    handle.queueTask((signal) => {
      if (signal.aborted || handle.signal.aborted) return;

      try {
        isHydrated = true;
        // Subscribe first so scroll state is fresh when the reduced-motion
        // re-render below runs.
        landingScroll.subscribe(syncToScroll, handle.signal);
        initReducedMotion(handle.signal, () => handle.update());
        startBrandCycle();
        scheduleParticleLoad(() => {
          if (handle.signal.aborted) return;
          void loadParticleCanvas().then(() => {
            if (!handle.signal.aborted) handle.update();
          });
        }, handle.signal);

        listenForKonamiCode(() => {
          brandMode = !brandMode;
          handle.update();
        }, handle.signal);

        handle.update();
      } catch (error) {
        isHydrated = false;
        console.error(error);
      }
    });

    return () => {
      if (!isHydrated) return null;

      return (
        <div mix={[appStyles]}>
          <PackageLogos />
          {ParticleCanvas ? (
            <ParticleCanvas
              brandGradientMode={brandMode}
              morphValueRef={morphValueRef}
              interactionPausedRef={interactionPausedRef}
              modelData={modelData}
              onError={markParticleCanvasFailed}
            />
          ) : null}
          <PresetGlow
            morphValueRef={morphValueRef}
            brandGradientMode={brandMode}
          />
          <ScrollLogo />
          <div mix={[topFadeGradientStyles]} />
          <LandingNav
            activeIndexRef={activeIndexRef}
            totalSections={presets.length}
            onJump={landingScroll.jumpToPreset}
            scrollYRef={scrollYRef}
          />
        </div>
      );
    };
  },
);

// Rendered inside the hero (rather than with the other enhancements) so the
// section links follow the hero's controls in tab order.
export let RemixLandingSectionNav = clientEntry(
  import.meta.url,
  function RemixLandingSectionNav(handle: Handle) {
    let isHydrated = false;

    handle.queueTask(() => {
      isHydrated = true;
      landingScroll.subscribe(() => handle.update(), handle.signal);
    });

    return () =>
      isHydrated ? (
        <SectionNav
          activeIndex={landingScroll.state.activeIndex}
          morphValue={landingScroll.state.morphValue}
          onJump={landingScroll.jumpToPreset}
        />
      ) : null;
  },
);
