/**
 * People stood in the world for scenes (config.story.actors): each a figure
 * (src/world/props/person.ts) with a body the player cannot walk through,
 * put at an `actorSpawn` marker (or away) by a scene's world state. Within a
 * few metres they turn to face the player. One is talked to with E: the
 * interactable `actor:<id>` (prompt from config), which a scene's `use` goal
 * waits for.
 */
import { Group, Mesh, type Scene } from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { config } from '../config';
import { createStylisedMaterial } from '../art/StylisedMaterial';
import type { Interactable } from '../core/interactions';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { LevelMarker } from '../world/levelTypes';
import { buildPerson } from '../world/props/person';
import { actorTarget } from './sceneFile';

type ActorId = keyof typeof config.story.actors;

interface Actor {
  id: ActorId;
  group: Group;
  body: RAPIER.RigidBody;
  /** The marker they stand at, or null (away). */
  at: string | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** The way they face when nobody is near (the marker's). */
  rest: number;
}

const BODY_RADIUS = 0.3;

export class Actors {
  private list: Actor[] = [];
  private markers: Map<string, LevelMarker>;
  private mat = createStylisedMaterial({});
  private root = new Group();

  constructor(
    scene: Scene,
    physics: PhysicsWorld,
    markers: LevelMarker[],
    private groundAt: (x: number, z: number) => number,
  ) {
    this.root.name = 'actors';
    scene.add(this.root);
    this.markers = new Map(markers.filter((m) => m.kind === 'actorSpawn').map((m) => [m.id, m]));
    for (const id of Object.keys(config.story.actors) as ActorId[]) {
      const look = config.story.actors[id];
      const mesh = new Mesh(buildPerson(look), this.mat.material);
      mesh.customDepthMaterial = this.mat.depth;
      mesh.castShadow = mesh.receiveShadow = true;
      const group = new Group();
      group.name = `actor_${id}`;
      group.add(mesh);
      group.visible = false;
      this.root.add(group);
      const half = look.height / 2;
      const body = physics.addKinematicBody([{ kind: 'cylinder', center: [0, half, 0], halfHeight: half, radius: BODY_RADIUS }], 'rock');
      body.setEnabled(false);
      this.list.push({ id, group, body, at: null, x: 0, y: 0, z: 0, yaw: 0, rest: 0 });
    }
  }

  /** Stand people at markers (null: away); those left out stay where they are. */
  set(where: Record<string, string | null>): void {
    for (const [id, at] of Object.entries(where)) {
      const a = this.list.find((q) => q.id === id);
      if (!a || a.at === at) continue;
      const m = at ? this.markers.get(at) : undefined;
      if (at && !m) console.warn(`No actorSpawn marker "${at}" for ${id}`);
      a.at = m ? at : null;
      a.group.visible = !!m;
      a.body.setEnabled(!!m);
      if (!m) continue;
      a.x = m.position[0];
      a.z = m.position[2];
      a.y = this.groundAt(a.x, a.z) + m.position[1];
      // Markers face -Z at rotation 0; the figure faces +Z.
      a.yaw = a.rest = (m.rotationY ?? 0) + Math.PI;
      a.group.position.set(a.x, a.y, a.z);
      a.group.rotation.y = a.yaw;
      a.body.setTranslation({ x: a.x, y: a.y, z: a.z }, true);
    }
  }

  /** Everyone away. */
  clear(): void {
    this.set(Object.fromEntries(this.list.map((a) => [a.id, null])));
  }

  /** Each frame: turn to face the player when they are near, back to rest when they go. */
  update(dt: number, player: { x: number; z: number }): void {
    for (const a of this.list) {
      if (!a.at) continue;
      const look = config.story.actors[a.id];
      const dx = player.x - a.x, dz = player.z - a.z;
      const want = Math.hypot(dx, dz) < look.face ? Math.atan2(dx, dz) : a.rest;
      let d = want - a.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const step = look.turn * dt;
      a.yaw += Math.abs(d) <= step ? d : Math.sign(d) * step;
      a.group.rotation.y = a.yaw;
    }
  }

  /** Those about, as things to use with E: a sphere round the chest. */
  interactables(): Interactable[] {
    return this.list
      .filter((a) => a.at)
      .map((a) => {
        const look = config.story.actors[a.id];
        return { id: actorTarget(a.id), center: [a.x, a.y + look.height * 0.72, a.z], shape: 'sphere', size: [look.reach], goto: null, prompt: look.prompt, use: null };
      });
  }
}
