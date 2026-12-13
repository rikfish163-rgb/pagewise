import { Container } from '@cloudflare/containers';

/**
 * Isolated Cloudflare Container running hardened offline XeLaTeX (TeX Live + ctexart/Fandol + TikZ + tcolorbox).
 * - Zero outbound internet (`enableInternet = false`)
 * - Scales to zero after 3 minutes of inactivity (`sleepAfter = '3m'`)
 * - Non-root `latex` UID + `shell_escape=f` / `openin_any=p` / `openout_any=p`
 */
export class LatexCompilerContainer extends Container<Cloudflare.Env> {
  defaultPort = 8080;
  sleepAfter = '3m';
  enableInternet = false;
  pingEndpoint = '/health';
}
