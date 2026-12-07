import { Transform, Type } from "class-transformer"
import {
  Equals,
  IsDefined,
  IsIn,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from "class-validator"

// The wire shape of `POST /player/actions` (contracts/player-api.md). The validation only checks
// types and sizes. Whether a hero, stage, node, slot or difficulty exists in the game data is the
// service's call: that is `INVALID_ACTION`, not `VALIDATION_FAILED`.

const MAX_ID_LENGTH = 64

// Item ids are lower-case UUIDs in the database. Lower-casing at the edge makes every action match
// an id the same way, whatever case the client sends.
const LowerCaseId = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.toLowerCase() : value
  )

export class EquipActionDto {
  @Equals("equip") type!: "equip"
  @LowerCaseId() @IsUUID() itemId!: string
  @IsString() @MaxLength(MAX_ID_LENGTH) heroId!: string
}

export class UnequipActionDto {
  @Equals("unequip") type!: "unequip"
  @IsString() @MaxLength(MAX_ID_LENGTH) heroId!: string
  @IsString() @MaxLength(MAX_ID_LENGTH) slot!: string
}

export class SelectHeroActionDto {
  @Equals("selectHero") type!: "selectHero"
  @IsString() @MaxLength(MAX_ID_LENGTH) heroId!: string
}

export class SelectStageActionDto {
  @Equals("selectStage") type!: "selectStage"
  @IsString() @MaxLength(MAX_ID_LENGTH) stageId!: string
}

export class SelectDifficultyActionDto {
  @Equals("selectDifficulty") type!: "selectDifficulty"
  @IsString() @MaxLength(MAX_ID_LENGTH) difficulty!: string
}

export class RankUpSkillNodeActionDto {
  @Equals("rankUpSkillNode") type!: "rankUpSkillNode"
  @IsString() @MaxLength(MAX_ID_LENGTH) heroId!: string
  @IsString() @MaxLength(MAX_ID_LENGTH) nodeId!: string
}

export class UpgradeItemActionDto {
  @Equals("upgradeItem") type!: "upgradeItem"
  @LowerCaseId() @IsUUID() itemId!: string
}

export class DismantleItemActionDto {
  @Equals("dismantleItem") type!: "dismantleItem"
  @LowerCaseId() @IsUUID() itemId!: string
}

export class EnhanceItemActionDto {
  @Equals("enhanceItem") type!: "enhanceItem"
  @LowerCaseId() @IsUUID() itemId!: string
}

export class ResetItemOptionsActionDto {
  @Equals("resetItemOptions") type!: "resetItemOptions"
  @LowerCaseId() @IsUUID() itemId!: string
}

// Feature 044 (contracts/server-api.md S2): whether the event is one the tutorial knows is the
// service's call (`INVALID_ACTION`).
export class TutorialActionDto {
  @Equals("tutorial") type!: "tutorial"
  @IsString() @MaxLength(MAX_ID_LENGTH) event!: string
}

// What an action of an unknown (or missing) type is parsed as: it only fails on its type.
export class UnknownActionDto {
  @IsIn([]) type!: string
}

export type PlayerActionDto =
  | EquipActionDto
  | UnequipActionDto
  | SelectHeroActionDto
  | SelectStageActionDto
  | SelectDifficultyActionDto
  | RankUpSkillNodeActionDto
  | UpgradeItemActionDto
  | DismantleItemActionDto
  | EnhanceItemActionDto
  | ResetItemOptionsActionDto
  | TutorialActionDto

const ACTION_SUBTYPES = [
  { value: EquipActionDto, name: "equip" },
  { value: UnequipActionDto, name: "unequip" },
  { value: SelectHeroActionDto, name: "selectHero" },
  { value: SelectStageActionDto, name: "selectStage" },
  { value: SelectDifficultyActionDto, name: "selectDifficulty" },
  { value: RankUpSkillNodeActionDto, name: "rankUpSkillNode" },
  { value: UpgradeItemActionDto, name: "upgradeItem" },
  { value: DismantleItemActionDto, name: "dismantleItem" },
  { value: EnhanceItemActionDto, name: "enhanceItem" },
  { value: ResetItemOptionsActionDto, name: "resetItemOptions" },
  { value: TutorialActionDto, name: "tutorial" },
]

export class PlayerActionRequestDto {
  @IsUUID() requestId!: string

  @IsDefined()
  @ValidateNested()
  @Type(() => UnknownActionDto, {
    keepDiscriminatorProperty: true,
    discriminator: { property: "type", subTypes: ACTION_SUBTYPES },
  })
  action!: PlayerActionDto
}
