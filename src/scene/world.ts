import * as THREE from 'three';
import type { KilnSim } from '../sim/solver';
import { Airflow, Plume } from './flow';
import { KilnModel } from './kilnModel';
import { HAZE, Site, sky } from './site';

/** A kiln with its surroundings, lights and moving parts. */
export class World {
  readonly scene = new THREE.Scene();
  readonly model: KilnModel;
  readonly site: Site;
  readonly flow: Airflow;
  readonly plume: Plume;

  constructor(readonly sim: KilnSim) {
    this.scene.fog = new THREE.Fog(HAZE, 170, 520);
    this.scene.add(sky());
    this.model = new KilnModel(sim);
    this.site = new Site(sim, this.model);
    this.flow = new Airflow(sim, this.model);
    this.plume = new Plume(sim, this.model);
    this.scene.add(this.site.group, this.model.group, this.flow.group, this.plume.group);
    this.scene.add(new THREE.HemisphereLight('#dfe8f2', '#8f7c64', 0.55));
    const sun = new THREE.DirectionalLight('#ffecd0', 3.3);
    sun.position.set(62, 74, 58);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.radius = 2.2;
    const c = sun.shadow.camera, e = this.model.extent;
    c.left = -e.x - 24; c.right = e.x + 24; c.top = e.z + 46; c.bottom = -e.z - 46; c.near = 1; c.far = 260;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
    this.scene.add(sun);
  }

  update(dt: number, pointScale: number, flow: boolean, plume = true): void {
    this.plume.group.visible = plume;
    this.model.update(dt);
    this.site.update(dt);
    this.flow.update(dt, pointScale, flow);
    this.plume.update(dt, pointScale);
  }
}
