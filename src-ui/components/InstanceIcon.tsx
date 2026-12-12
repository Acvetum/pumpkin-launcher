import { getDefaultInstanceIcon, useServerIcon } from "../lib/sessionCache";
import type { InstanceProfile } from "../types";

interface InstanceIconProps {
  instance: InstanceProfile;
  className?: string;
}

/**
 * Displays the server's 64x64 SLP favicon (cached in RAM per launcher session)
 * when the instance has a server address with an icon, otherwise falls back to
 * the default instance icon.
 */
export function InstanceIcon({ instance, className = "w-8 h-8 pixelated shrink-0" }: InstanceIconProps) {
  const serverIcon = useServerIcon(instance.server_address);
  const src = serverIcon ?? getDefaultInstanceIcon(instance);
  return <img src={src} alt={instance.name} className={className} />;
}
