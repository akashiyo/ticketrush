import type { Redis } from "ioredis";

import type { RegistreJetonsConsommes } from "../domaine/ports.js";

/**
 * Anti-rejeu des jetons d'accès dans Redis (ADR 011) : `SET jti:<jti> 1 NX EX <durée restante>`.
 * La clé disparaît avec le jeton : Redis ne garde jamais plus que les jetons encore valides.
 */
export class RegistreJetonsRedis implements RegistreJetonsConsommes {
  constructor(
    private readonly redis: Redis,
    private readonly maintenant: () => Date = () => new Date(),
  ) {}

  async consommer(jti: string, expireLe: Date): Promise<boolean> {
    const resteSec = Math.max(
      1,
      Math.ceil((expireLe.getTime() - this.maintenant().getTime()) / 1000),
    );
    return (await this.redis.set(cle(jti), "1", "EX", resteSec, "NX")) === "OK";
  }

  async rendre(jti: string): Promise<void> {
    await this.redis.del(cle(jti));
  }
}

const cle = (jti: string): string => `jti:${jti}`;
