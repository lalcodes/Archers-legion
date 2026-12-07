import { SportId } from '../schemas/auth';
import { SportModule, validateSportModule } from './contract';

/**
 * Sport-agnostic module registry.
 * Core code queries this registry instead of hard-coding sport names.
 */
export class SportModuleRegistry {
  private readonly modules = new Map<SportId, SportModule>();

  register(candidate: unknown): SportModule {
    const result = validateSportModule(candidate);
    if (!result.ok) {
      throw new Error(`Failed to register sport module: ${result.error}`);
    }
    const { module } = result;
    if (this.modules.has(module.config.id)) {
      throw new Error(`Sport module '${module.config.id}' is already registered.`);
    }
    this.modules.set(module.config.id, module);
    return module;
  }

  /**
   * Attempts to register a module without throwing on malformed config.
   */
  tryRegister(candidate: unknown): { ok: true; module: SportModule } | { ok: false; error: string } {
    const result = validateSportModule(candidate);
    if (!result.ok) {
      return result;
    }
    if (this.modules.has(result.module.config.id)) {
      return { ok: false, error: `Sport module '${result.module.config.id}' is already registered.` };
    }
    this.modules.set(result.module.config.id, result.module);
    return { ok: true, module: result.module };
  }

  get(sportId: SportId): SportModule | undefined {
    return this.modules.get(sportId);
  }

  require(sportId: SportId): SportModule {
    const mod = this.modules.get(sportId);
    if (!mod) {
      throw new Error(`Unknown sport module: '${sportId}'`);
    }
    return mod;
  }

  list(): SportModule[] {
    return Array.from(this.modules.values());
  }

  getDefault(): SportModule | undefined {
    const first = this.modules.values().next();
    return first.done ? undefined : first.value;
  }

  has(sportId: SportId): boolean {
    return this.modules.has(sportId);
  }
}
