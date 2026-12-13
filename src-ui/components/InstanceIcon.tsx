import { useServerIcon } from "../lib/sessionCache";
import type { InstanceProfile } from "../types";

interface InstanceIconProps {
  instance: InstanceProfile;
  className?: string;
}

/**
 * Instance icon rules:
 * - Has server IP + server returns favicon -> show server favicon
 * - Has server IP + no server favicon (or offline) -> show grayscale Pumpkin icon
 * - No server IP (Singleplayer) -> show full-color Pumpkin icon
 */
export function InstanceIcon({
  instance,
  className = "w-8 h-8 pixelated shrink-0",
}: InstanceIconProps) {
  const serverIcon = useServerIcon(instance.server_address);
  const hasServerIp = Boolean(
    instance.server_address && instance.server_address.trim().length > 0
  );
  const src = serverIcon ?? "/assets/brand.png";
  const isGrayPumpkin = !serverIcon && hasServerIp;

  return (
    <img
      src={src}
      alt={instance.name}
      className={`${className}${isGrayPumpkin ? " grayscale opacity-75" : ""}`}
    />
  );
}
