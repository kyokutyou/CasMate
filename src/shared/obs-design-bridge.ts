export const obsDesignTargets = ['comments', 'speech', 'clock'] as const;
export type ObsDesignTarget = typeof obsDesignTargets[number];
export function isObsDesignTarget(value: unknown): value is ObsDesignTarget {
  return obsDesignTargets.some(target => value === target);
}
export interface ObsDesignBridge {
  onTarget(listener: (target: ObsDesignTarget) => void): () => void;
  onCloseRequest(listener: () => void): () => void;
  closeReady(): void;
}
declare global { interface Window { casmateObsDesign?: ObsDesignBridge } }
