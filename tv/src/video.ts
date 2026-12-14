// Smooth camera video: go2rtc's MSE stream (fragmented MP4 over a WebSocket) inside a <video>.
// It goes through the Frigate integration's proxy in HA (/api/frigate/<client_id>/mse/api/ws), so no add-on port is
// exposed, and the URL is signed by HA (auth/sign_path) because a browser WebSocket cannot send the token header.
// Cameras without that path (not from Frigate) return null and the card keeps MJPEG. Measurements: docs/camera-video.md.
import type { Connection } from "home-assistant-js-websocket";
import type { Entity } from "../../core/src/hass";
import type { LiveVideo } from "../../core/src/render";

// What go2rtc may send, video only: the dashboard is muted, and audio would only cost bandwidth.
const CODECS = ["avc1.640029", "avc1.64002A", "avc1.640033", "hvc1.1.6.L153.B0"];
// Tizen 5's MSE decoder plays up to 1080p: a 2560x1440 H.264 stream decodes ~2 frames per second.
const MAX_W = 1920;
const MAX_H = 1080;
const FIRST_FRAME_MS = 10000; // no picture by then: give up, the card falls back to MJPEG
const MAX_LAG_S = 1.5; // further behind the live edge than this: jump to it
const KEEP_S = 10; // buffer kept behind the playhead

export function mseVideo(conn: Connection, haUrl: string): LiveVideo {
  const MS: any = (window as any).MediaSource;
  const codecs = MS ? CODECS.filter((c) => MS.isTypeSupported('video/mp4; codecs="' + c + '"')) : [];
  return {
    play(entity: Entity, stream: string | undefined, box: HTMLElement, playing: () => void, failed: (why: string) => void) {
      const a = entity.attributes;
      const main = stream || a.camera_name;
      if (!codecs.length || !main || !a.client_id) return null;
      // Too big for the TV: Frigate's usual sub stream (go2rtc name "<camera>_sub"), unless the card names a stream.
      let stopCur = start(main, () => {
        if (stream) return failed("stream larger than " + MAX_W + "x" + MAX_H);
        stopCur = start(main + "_sub", () => failed("main and _sub streams larger than " + MAX_W + "x" + MAX_H));
      });
      return () => stopCur();

      function start(src: string, tooBig: () => void): () => void {
        let stopped = false;
        let ws: WebSocket | undefined;
        let sb: any;
        let queue: ArrayBuffer[] = [];
        const video = document.createElement("video");
        video.muted = true;
        video.autoplay = true;
        video.className = "zb-cam-video";
        const ms = new MS();
        const blobUrl = URL.createObjectURL(ms);
        video.src = blobUrl;
        box.appendChild(video);

        const timer = setTimeout(() => fail("no picture in " + FIRST_FRAME_MS / 1000 + " s"), FIRST_FRAME_MS);
        video.addEventListener("loadedmetadata", () => {
          if (video.videoWidth <= MAX_W && video.videoHeight <= MAX_H) return;
          stop();
          tooBig();
        });
        video.addEventListener("playing", function once() {
          video.removeEventListener("playing", once);
          clearTimeout(timer);
          if (!stopped) playing();
        });

        function stop() {
          if (stopped) return;
          stopped = true;
          clearTimeout(timer);
          if (ws) {
            ws.onclose = ws.onmessage = ws.onerror = null;
            ws.close();
          }
          queue = [];
          // Detaching the source and calling load() is what releases the hardware decoder on the TV.
          video.removeAttribute("src");
          video.load();
          URL.revokeObjectURL(blobUrl);
          if (video.parentNode) video.parentNode.removeChild(video);
        }
        function fail(why: string) {
          if (stopped) return;
          stop();
          failed(why);
        }

        function pump() {
          if (stopped || !sb || sb.updating) return;
          try {
            if (queue.length) {
              const parts = queue;
              queue = [];
              sb.appendBuffer(parts.length === 1 ? parts[0] : concat(parts));
              return;
            }
            const b = sb.buffered;
            if (!b.length) return;
            const end = b.end(b.length - 1);
            if (video.currentTime < end - MAX_LAG_S) video.currentTime = end - 0.2; // stay live
            if (video.paused) video.play().catch(() => {});
            if (video.currentTime - b.start(0) > KEEP_S) sb.remove(b.start(0), video.currentTime - KEEP_S / 2);
          } catch (e) {
            fail("source buffer: " + e);
          }
        }

        ms.addEventListener("sourceopen", () => {
          const path = "/api/frigate/" + encodeURIComponent(a.client_id) + "/mse/api/ws?src=" + encodeURIComponent(src);
          conn.sendMessagePromise<{ path: string }>({ type: "auth/sign_path", path, expires: 30 }).then(
            (r) => {
              if (stopped) return;
              ws = new WebSocket(haUrl.replace(/^http/, "ws") + r.path);
              ws.binaryType = "arraybuffer";
              ws.onopen = () => ws!.send(JSON.stringify({ type: "mse", value: codecs.join(",") }));
              ws.onmessage = (m) => {
                if (typeof m.data !== "string") {
                  queue.push(m.data);
                  return pump();
                }
                const msg = JSON.parse(m.data);
                if (msg.type === "error") return fail("go2rtc: " + msg.value);
                if (msg.type !== "mse" || sb) return;
                try {
                  sb = ms.addSourceBuffer(msg.value);
                  sb.mode = "segments";
                  sb.addEventListener("updateend", pump);
                } catch (e) {
                  fail("codec " + msg.value + ": " + e);
                }
              };
              ws.onerror = () => fail("websocket error");
              ws.onclose = () => fail("websocket closed");
            },
            (e) => fail("sign_path: " + JSON.stringify(e)),
          );
        });
        return stop;
      }
    },
  };
}

function concat(parts: ArrayBuffer[]): ArrayBuffer {
  let n = 0;
  for (const p of parts) n += p.byteLength;
  const out = new Uint8Array(n);
  n = 0;
  for (const p of parts) {
    out.set(new Uint8Array(p), n);
    n += p.byteLength;
  }
  return out.buffer;
}
