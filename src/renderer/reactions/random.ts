import type { ReactionEvent } from '../../shared/listener-reactions';

/** Each display uses the event identity to reproduce the same random choices. */
export function reactionRandom(event: Pick<ReactionEvent, 'instance' | 'sequence' | 'kind'>) {
  let seed = 2166136261;
  for (const character of `${event.instance}:${event.sequence}:${event.kind}`) {
    seed = Math.imul(seed ^ character.charCodeAt(0), 16777619) >>> 0;
  }
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
