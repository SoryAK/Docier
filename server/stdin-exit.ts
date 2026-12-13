import type { Readable } from "node:stream";

// The desktop app holds a pipe to the server's stdin and closes it when its
// window closes, or the system closes it when the app dies. Either way the
// server shuts down on its own. Only the desktop app asks for this, so
// `pnpm dev` and `pnpm start` keep running when their stdin closes.
export function exitWhenStdinCloses(
  stdin: Readable,
  env: NodeJS.ProcessEnv,
  exit: () => void,
): boolean {
  if (env.DOCIER_EXIT_ON_STDIN_CLOSE !== "1") return false;
  let done = false;
  const once = () => {
    if (done) return;
    done = true;
    exit();
  };
  stdin.on("end", once);
  stdin.on("close", once);
  stdin.on("error", once);
  stdin.resume();
  return true;
}
