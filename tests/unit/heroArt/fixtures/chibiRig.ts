// A small chibi-like Spriter rig for the bake tests (feature 017 T046; research R19.1): 8 bones,
// the 9 part objects, weapon objects at alpha 0, five animations plus the feature 027 skill animations (Jump Start,
// Jump Loop, Throwing). Values are in Spriter space
// (degrees, y up); the bake tests state their expectations in screen convention.

import { parseScml } from "../../../../scripts/hero-art/scml.ts"
import type { ScmlEntity } from "../../../../scripts/hero-art/scml.ts"

export interface RigOptions {
  // Bone ids (the Head bone is found through the object it carries, never by id)
  headBoneId?: number
  handRightBoneId?: number
  // Canvas size of the Head image
  headSize?: number
  // Body canvas pivot (Spriter convention); the default is (0, 1), the top-left corner
  bodyPivot?: [number, number]
  // false: no Face timeline and no Face files (knight3)
  withFace?: boolean
  // false: no "Idle Blinking" animation (knight3)
  withBlinking?: boolean
  // The Head object's local position in its bone (Spriter space)
  headLocal?: [number, number]
  // The Head bone's angle in degrees (Spriter space)
  headBoneAngle?: number
  // Body bone x at the second key of Dying (the end pose)
  dyingBodyX?: number
  // The Body object moves relative to its bone in the second key of Walking (a bake error)
  moveBodyInWalk?: boolean
  // feature 027: Body bone x at the end of the skill animations (default 200, as the other clips)
  skillBodyEndX?: number
  // Extra timelines that are not parts and must be ignored
  extraTimelines?: string[]
}

interface FileDef {
  name: string
  width: number
  height: number
  pivot: [number, number]
}

interface BoneDef {
  id: number
  parent?: number
  // One attribute string per key
  keys: string[]
}

interface ObjectDef {
  timeline: string
  bone?: number
  z: number
  local: string[]
  // The file name per key
  files: string[]
}

interface AnimationDef {
  name: string
  length: number
  times: number[]
  bones: BoneDef[]
  objects: ObjectDef[]
}

function filesFor(options: RigOptions): FileDef[] {
  const head = options.headSize ?? 480
  const files: FileDef[] = [
    { name: "Body.png", width: 320, height: 320, pivot: options.bodyPivot ?? [0, 1] },
    { name: "Head.png", width: head, height: head, pivot: [0, 1] },
    { name: "Right Arm.png", width: 128, height: 128, pivot: [0, 1] },
    { name: "Right Hand.png", width: 128, height: 128, pivot: [0, 1] },
    { name: "Left Arm.png", width: 128, height: 128, pivot: [0, 1] },
    { name: "Left Hand.png", width: 128, height: 128, pivot: [0, 1] },
    { name: "Left Leg.png", width: 128, height: 128, pivot: [0, 1] },
    { name: "Right Leg.png", width: 128, height: 128, pivot: [0, 1] },
    { name: "Sword.png", width: 400, height: 128, pivot: [0, 1] },
    { name: "SlashFX.png", width: 496, height: 496, pivot: [0, 1] },
    { name: "Weapon.png", width: 100, height: 100, pivot: [0, 1] },
    { name: "Bow.png", width: 100, height: 100, pivot: [0, 1] },
    { name: "Arrow.png", width: 100, height: 100, pivot: [0, 1] },
  ]
  if (options.withFace !== false) {
    for (const number of ["01", "02", "03"]) {
      files.push({ name: `Face ${number}.png`, width: 320, height: 240, pivot: [0, 1] })
    }
  }
  return files
}

function bonesFor(options: RigOptions, bodyX: string[]): BoneDef[] {
  const headBone = options.headBoneId ?? 3
  const handRightBone = options.handRightBoneId ?? 7
  const headAngle = options.headBoneAngle ?? 90
  const constant = (attrs: string): string[] => bodyX.map(() => attrs)
  // Parents come first. Body bone: x animated, y 300. Head bone: child of the body, 50 above it.
  return [
    { id: 0, keys: constant('x="-20" y="0"') },
    { id: 1, keys: constant('x="20" y="0"') },
    { id: 2, keys: bodyX.map((x) => `x="${x}" y="300"`) },
    { id: headBone, parent: 2, keys: constant(`x="0" y="50" angle="${headAngle}"`) },
    { id: 4, parent: 2, keys: constant('x="-30" y="40"') },
    { id: 5, parent: 2, keys: constant('x="30" y="40"') },
    { id: 6, parent: 4, keys: constant('x="0" y="-20"') },
    { id: handRightBone, parent: 5, keys: constant('x="0" y="-20"') },
  ]
}

function objectsFor(options: RigOptions, keyCount: number, faceFiles: string[]): ObjectDef[] {
  const headBone = options.headBoneId ?? 3
  const handRightBone = options.handRightBoneId ?? 7
  const [headX, headY] = options.headLocal ?? [-240, 240]
  const same = (value: string): string[] => Array.from({ length: keyCount }, () => value)
  const sameFile = (name: string): string[] => Array.from({ length: keyCount }, () => name)
  const objects: ObjectDef[] = [
    // The weapon objects are at alpha 0 in every clip and have no parent
    {
      timeline: "SlashFX",
      z: 0,
      local: same('x="5" y="5" a="0"'),
      files: sameFile("SlashFX.png"),
    },
    {
      timeline: "Sword",
      z: 1,
      local: same('x="6" y="6" a="0"'),
      files: sameFile("Sword.png"),
    },
    {
      timeline: "Left Hand",
      bone: 6,
      z: 2,
      local: same('x="-64" y="64"'),
      files: sameFile("Left Hand.png"),
    },
    {
      timeline: "Left Arm",
      bone: 4,
      z: 3,
      local: same('x="-60" y="60"'),
      files: sameFile("Left Arm.png"),
    },
    {
      timeline: "Left Leg",
      bone: 0,
      z: 4,
      local: same('x="-64" y="64"'),
      files: sameFile("Left Leg.png"),
    },
    {
      timeline: "Right Leg",
      bone: 1,
      z: 5,
      local: same('x="-64" y="64"'),
      files: sameFile("Right Leg.png"),
    },
    {
      timeline: "Body",
      bone: 2,
      z: 6,
      local: same('x="-160" y="160"'),
      files: sameFile("Body.png"),
    },
    {
      timeline: "Head",
      bone: headBone,
      z: 7,
      local: same(`x="${headX}" y="${headY}"`),
      files: sameFile("Head.png"),
    },
  ]
  if (options.withFace !== false) {
    objects.push({
      timeline: "Face 01",
      bone: headBone,
      z: 8,
      local: same('x="-100" y="100"'),
      files: faceFiles,
    })
  }
  objects.push(
    {
      timeline: "Right Hand",
      bone: handRightBone,
      z: 9,
      local: same('x="-64" y="64"'),
      files: sameFile("Right Hand.png"),
    },
    {
      timeline: "Right Arm",
      bone: 5,
      z: 10,
      local: same('x="-60" y="60"'),
      files: sameFile("Right Arm.png"),
    }
  )
  for (const [index, name] of (options.extraTimelines ?? []).entries()) {
    objects.push({
      timeline: name,
      z: 20 + index,
      local: same('x="1" y="1" a="0"'),
      files: sameFile("Sword.png"),
    })
  }
  return objects
}

function animationDef(
  options: RigOptions,
  name: string,
  length: number,
  times: number[],
  bodyX: string[],
  faceFiles?: string[]
): AnimationDef {
  const faces = faceFiles ?? times.map(() => "Face 01.png")
  return {
    name,
    length,
    times,
    bones: bonesFor(options, bodyX),
    objects: objectsFor(options, times.length, faces),
  }
}

function animationXml(definition: AnimationDef, fileIds: Map<string, number>): string {
  const timelines: string[] = []
  const objectTimelineIds = definition.objects.map((object) => {
    const id = timelines.length
    const keys = definition.times
      .map(
        (time, index) =>
          `<key id="${index}" time="${time}" spin="0"><object folder="0" file="${fileIds.get(object.files[index])}" ${object.local[index]}/></key>`
      )
      .join("")
    timelines.push(`<timeline id="${id}" name="${object.timeline}">${keys}</timeline>`)
    return id
  })
  const boneTimelineIds = definition.bones.map((bone) => {
    const id = timelines.length
    const keys = definition.times
      .map(
        (time, index) =>
          `<key id="${index}" time="${time}" spin="0"><bone ${bone.keys[index]}/></key>`
      )
      .join("")
    timelines.push(
      `<timeline id="${id}" obj="${bone.id}" name="bone_${String(bone.id).padStart(3, "0")}" object_type="bone">${keys}</timeline>`
    )
    return id
  })
  const mainline = definition.times
    .map((time, keyIndex) => {
      const boneRefs = definition.bones
        .map(
          (bone, index) =>
            `<bone_ref id="${bone.id}" ${bone.parent === undefined ? "" : `parent="${bone.parent}"`} timeline="${boneTimelineIds[index]}" key="${keyIndex}"/>`
        )
        .join("")
      const objectRefs = definition.objects
        .map(
          (object, index) =>
            `<object_ref id="${index}" ${object.bone === undefined ? "" : `parent="${object.bone}"`} timeline="${objectTimelineIds[index]}" key="${keyIndex}" z_index="${object.z}"/>`
        )
        .join("")
      return `<key id="${keyIndex}" time="${time}">${boneRefs}${objectRefs}</key>`
    })
    .join("")
  return `<animation id="0" name="${definition.name}" length="${definition.length}" interval="100" l="-475" t="-731" r="424" b="168"><mainline>${mainline}</mainline>${timelines.join("")}</animation>`
}

export function chibiRigXml(options: RigOptions = {}): string {
  const files = filesFor(options)
  const fileIds = new Map(files.map((file, index) => [file.name, index]))
  const fileXml = files
    .map(
      (file, index) =>
        `<file id="${index}" name="${file.name}" width="${file.width}" height="${file.height}" pivot_x="${file.pivot[0]}" pivot_y="${file.pivot[1]}"/>`
    )
    .join("")
  const withFace = options.withFace !== false
  const walkEndAttrs = options.moveBodyInWalk ? ['x="-160" y="160"', 'x="-150" y="160"'] : null
  const definitions: AnimationDef[] = [
    // Body bone x: 100 at key 0, 200 at the middle key
    animationDef(options, "Idle", 600, [0, 300], ["100", "200"]),
    animationDef(options, "Walking", 800, [0, 400], ["100", "200"]),
    animationDef(options, "Running", 400, [0, 200], ["100", "200"]),
    animationDef(
      options,
      "Dying",
      500,
      [0, 500],
      ["100", String(options.dyingBodyX ?? 200)],
      ["Face 03.png", "Face 03.png"]
    ),
  ]
  // The skill animations end at the same Body x as the others unless a test asks for more
  const skillEnd = String(options.skillBodyEndX ?? 200)
  // feature 027: the skill animations every hero look is checked against (bakePlacements) and the
  // hero rigs bake (Jump Start, Jump Loop for the Warrior, Throwing for the Archer)
  definitions.push(
    animationDef(options, "Jump Start", 400, [0, 200], ["100", skillEnd]),
    animationDef(options, "Jump Loop", 300, [0, 150], ["100", skillEnd]),
    animationDef(options, "Throwing", 500, [0, 250], ["100", skillEnd])
  )
  if (options.withBlinking !== false) {
    // The face switches to the blink expression at 300 ms
    definitions.push(
      animationDef(
        options,
        "Idle Blinking",
        600,
        [0, 300],
        ["100", "200"],
        withFace ? ["Face 01.png", "Face 02.png"] : undefined
      )
    )
  }
  if (walkEndAttrs) {
    const walking = definitions[1]
    const body = walking.objects.find((object) => object.timeline === "Body")
    if (body) body.local = walkEndAttrs
  }
  const animations = definitions.map((definition) => animationXml(definition, fileIds)).join("")
  return `<spriter_data scml_version="1.0"><folder id="0">${fileXml}</folder><entity id="0" name="Fixture">${animations}</entity></spriter_data>`
}

export function chibiRig(options: RigOptions = {}): ScmlEntity {
  return parseScml(chibiRigXml(options)).entities[0]
}
