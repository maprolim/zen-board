// Default icons per domain/state, as in HA. Only these paths are bundled (esbuild drops the rest of @mdi/js).
import * as m from "@mdi/js";
import type { Entity } from "./hass";

const DOMAIN: Record<string, [string, string?]> = {
  // [icon when on/active, icon when off]
  light: [m.mdiLightbulb, m.mdiLightbulbOutline],
  switch: [m.mdiToggleSwitch, m.mdiToggleSwitchOffOutline],
  input_boolean: [m.mdiToggleSwitch, m.mdiToggleSwitchOffOutline],
  fan: [m.mdiFan, m.mdiFanOff],
  cover: [m.mdiWindowShutterOpen, m.mdiWindowShutter],
  lock: [m.mdiLock, m.mdiLockOpenVariant],
  climate: [m.mdiThermostat],
  media_player: [m.mdiCast, m.mdiCastOff],
  scene: [m.mdiPalette],
  script: [m.mdiScriptText],
  automation: [m.mdiRobot, m.mdiRobotOff],
  button: [m.mdiButtonPointer],
  input_button: [m.mdiButtonPointer],
  camera: [m.mdiVideo],
  person: [m.mdiAccount],
  sun: [m.mdiWhiteBalanceSunny, m.mdiWeatherNight],
  weather: [m.mdiWeatherPartlyCloudy],
  vacuum: [m.mdiRobotVacuum],
  binary_sensor: [m.mdiCheckboxMarkedCircle, m.mdiCheckboxBlankCircleOutline],
  sensor: [m.mdiEye],
  zone: [m.mdiMapMarkerRadius],
  input_number: [m.mdiRayVertex],
  input_select: [m.mdiFormatListBulleted],
  select: [m.mdiFormatListBulleted],
  number: [m.mdiRayVertex],
  siren: [m.mdiBullhorn],
  update: [m.mdiPackageUp, m.mdiPackage],
};

const DEVICE_CLASS: Record<string, [string, string?]> = {
  temperature: [m.mdiThermometer],
  humidity: [m.mdiWaterPercent],
  power: [m.mdiFlash],
  energy: [m.mdiLightningBolt],
  battery: [m.mdiBattery],
  illuminance: [m.mdiBrightness5],
  door: [m.mdiDoorOpen, m.mdiDoorClosed],
  garage_door: [m.mdiGarageOpen, m.mdiGarage],
  window: [m.mdiWindowOpen, m.mdiWindowClosed],
  motion: [m.mdiMotionSensor, m.mdiMotionSensorOff],
  occupancy: [m.mdiHomeAccount, m.mdiHomeOutline],
  presence: [m.mdiHomeAccount, m.mdiHomeOutline],
  moisture: [m.mdiWaterAlert, m.mdiWaterOff],
  smoke: [m.mdiSmokeDetectorAlert, m.mdiSmokeDetector],
  plug: [m.mdiPowerPlug, m.mdiPowerPlugOff],
  outlet: [m.mdiPowerSocket, m.mdiPowerPlugOff],
  connectivity: [m.mdiCheckNetworkOutline, m.mdiCloseNetworkOutline],
};

export const FALLBACK = m.mdiBookmark;

/** SVG path of the default icon for this entity in its current state. */
export function defaultIcon(entity: Entity | undefined, entityId: string): string {
  const domain = entityId.split(".")[0];
  const dc = entity?.attributes.device_class;
  const pair = (dc && DEVICE_CLASS[dc]) || DOMAIN[domain];
  if (!pair) return FALLBACK;
  return isActive(entity) || !pair[1] ? pair[0] : pair[1];
}

const OFF = ["off", "closed", "locked", "unavailable", "unknown", "idle", "standby", "not_home", "docked", "below_horizon"];
export function isActive(entity: Entity | undefined): boolean {
  if (!entity) return false;
  const d = entity.entity_id.split(".")[0];
  if (d === "lock") return entity.state === "locked"; // lock: the closed padlock is the "on" icon
  return OFF.indexOf(entity.state) < 0;
}
