declare const brand: unique symbol;

export type Brand<T, B extends string> = T & { readonly [brand]: B };

export type ItemId = Brand<string, "ItemId">;
export type RunId = Brand<string, "RunId">;
export type SkillCardId = Brand<string, "SkillCardId">;
export type StageId = Brand<string, "StageId">;

export const toItemId = (raw: string): ItemId => raw as ItemId;
export const toRunId = (raw: string): RunId => raw as RunId;
export const toSkillCardId = (raw: string): SkillCardId => raw as SkillCardId;
export const toStageId = (raw: string): StageId => raw as StageId;
