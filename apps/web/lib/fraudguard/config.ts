/** FraudGuard is advisory only. An unknown value fails closed. */
export function fraudGuardMode(
  env: NodeJS.ProcessEnv = process.env,
): "off" | "advisory" {
  return env.MAPABLE_FRAUDGUARD_MODE === "advisory" ? "advisory" : "off";
}

export class FraudGuardError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "FraudGuardError";
  }
}

export function assertFraudGuardEnabled(): void {
  if (fraudGuardMode() !== "advisory") {
    throw new FraudGuardError(
      "FRAUDGUARD_DISABLED",
      503,
      "Invoice review is not enabled in this environment.",
    );
  }
}
