import { SportId, validateSportModule } from '@archers-legion/shared';
import type { WebSportModule } from './types';
import { archeryWebModule } from './archery';

export class WebSportRegistry {
  private readonly modules = new Map<SportId, WebSportModule>();

  register(webMod: WebSportModule): void {
    const check = validateSportModule(webMod.base);
    if (!check.ok) {
      throw new Error(`Invalid web sport module: ${check.error}`);
    }
    this.modules.set(check.module.config.id, webMod);
  }

  get(sportId: SportId): WebSportModule | undefined {
    return this.modules.get(sportId);
  }

  list(): WebSportModule[] {
    return Array.from(this.modules.values());
  }

  getDefault(): WebSportModule {
    const first = this.modules.values().next();
    if (first.done) {
      throw new Error('No sport modules are registered.');
    }
    return first.value;
  }
}

export function createWebSportRegistry(): WebSportRegistry {
  const registry = new WebSportRegistry();
  registry.register(archeryWebModule);
  return registry;
}

export const defaultWebSportRegistry = createWebSportRegistry();
