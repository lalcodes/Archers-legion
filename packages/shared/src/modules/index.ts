import { SportModuleRegistry } from './registry';
import { archeryModule } from './archery';

export * from './contract';
export * from './registry';
export { archeryModule } from './archery';

/**
 * Default shared sport registry with all shipped sport modules registered.
 * To add a new sport, create its module folder and register it here.
 */
export function createDefaultSportRegistry(): SportModuleRegistry {
  const registry = new SportModuleRegistry();
  registry.register(archeryModule);
  return registry;
}
