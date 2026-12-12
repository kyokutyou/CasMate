import type { ReactionEvent } from '../../shared/listener-reactions';
import { reactionSizeScale } from '../../shared/listener-reactions';
import { reactionEventAge } from './event-age';
import { playReactionSticker } from './stickers/player';
import { playReactionHearts } from './heart-player';
import { reactionRandom } from './random';

/** Stable per-event locations shared by OBS and the one-way desktop bridge. */
export function playReactionParticles(container: HTMLElement, event: ReactionEvent, testAnchor?: { x: number; y: number }) {
  if (event.kind === 'sticker') { playReactionSticker(container, event, testAnchor); return; }
  if (event.kind === 'heart') { playReactionHearts(container, event, testAnchor); return; }
  const age = reactionEventAge(event.at);
  const cheer = event.kind === 'cheer';
  if (!event.accepting || (!cheer && event.kind !== 'clap') || age === null || age >= (cheer ? 2100 : 2340)) return;
  const width = container.clientWidth, height = container.clientHeight;
  if (!width || !height) return;
  const random = reactionRandom(event);
  for (let i = 0; i < (cheer ? 1 : 5); i++) {
    const left = cheer ? 35 + random() * 30 : 8 + random() * 84;
    if (age >= 2100 + i * 60) continue;
    while (container.childElementCount >= 100) container.firstElementChild?.remove();
    if (cheer) while (container.querySelectorAll('.reaction-cheer').length >= 5) container.querySelector('.reaction-cheer')?.remove();
    const item = document.createElement('span');
    item.className = cheer ? 'reaction-particle reaction-cheer' : 'reaction-particle'; item.textContent = cheer ? 'がんばれ！' : '👏';
    item.style.left = `${(testAnchor ? testAnchor.x * 100 : left)}%`;
    if (testAnchor) Object.assign(item.style, { top: `${testAnchor.y * 100}%`, bottom: 'auto', translate: '0 -50%' });
    item.style.fontSize = `${(cheer ? 36 : 64) * width / (event.frame?.canvasWidth ?? 1920) * reactionSizeScale(event.sizeScale)}px`;
    container.append(item);
    const animation = item.animate([
      { transform: 'translate3d(-50%,0,0)', opacity: 0 },
      { offset: .15, opacity: 1 },
      { transform: `translate3d(-50%,-${height * .7}px,0)`, opacity: 0 },
    ], { duration: 2100, delay: i * 60, fill: 'both', easing: 'linear' });
    animation.currentTime = age;
    void animation.finished.then(() => item.remove(), () => item.remove());
    setTimeout(() => item.remove(), Math.max(0, (cheer ? 2100 : 3000) - age));
  }
}
