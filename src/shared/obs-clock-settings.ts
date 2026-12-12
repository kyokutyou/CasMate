import { defaultClockDesign, defaultClockOptions, validateClockDesign, validateClockOptions, type ClockDesign, type ClockOptions } from './obs-clock';
import { parseSavedDesignCollection, type SavedDesignCollection } from './saved-obs-designs';

export interface ObsClockSettings {
  options: ClockOptions;
  design: ClockDesign;
  saved: SavedDesignCollection<ClockDesign>;
}

export function defaultObsClockSettings(): ObsClockSettings {
  return { options: structuredClone(defaultClockOptions), design: structuredClone(defaultClockDesign), saved: { nextNumber: 1, items: [] } };
}

export function validateObsClockSettings(input: unknown): ObsClockSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 3 ||
      !Object.hasOwn(input, 'options') || !Object.hasOwn(input, 'design') || !Object.hasOwn(input, 'saved')) {
    throw new Error('日時表示の設定項目を確認してください。');
  }
  const value = input as Record<string, unknown>;
  return {
    options: validateClockOptions(value.options),
    design: validateClockDesign(value.design),
    saved: parseSavedDesignCollection(value.saved, validateClockDesign),
  };
}
