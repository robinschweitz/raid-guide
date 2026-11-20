// The owner's playbook as the engine reads it: today's version 2 (server/playbooks/<boss>.json, made with
// the tactics editor). Version 3 (stages, mechanic rules, steps; docs/TRAINING-DESIGN.md §3) replaces
// it after the spike.

export interface Who { role?: string; index?: number; class?: string; name?: string }
export interface Slot { id: string; label?: string; who: Who }

export interface Placement {
  mode: "fixed" | "boss" | "spread" | "stay" | "same" | "same-phase" | "pull";
  at?: [number, number];
  distance?: number;
  angle?: number;
  radius?: number;
  center?: "point" | "boss";
  as?: string;
  phase?: string;
  react?: string;
  reactDistance?: number;
  holdBoss?: boolean;
  holdOff?: number;
  tolerance?: number;
  notes?: string;
}

export interface Phase {
  id: string;
  label?: string;
  when: string;
  difficulty?: "normal" | "heroic";
  /** storm-soon: seconds before the cast; pull: its length in seconds. */
  lead?: number;
  places: Record<string, Placement>;
}

export interface Playbook {
  version?: number;
  boss: string;
  middle: [number, number];
  entrance?: [number, number];
  allow?: string[];
  hazards?: number[];
  slots: Slot[];
  phases: Phase[];
}
