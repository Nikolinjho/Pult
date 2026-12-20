import { IconMotion } from "./IconMotion";
import { HugeIcon, type IconProps } from "./HugeIcon";

export function Icon(props: IconProps) {
  return (
    <IconMotion name={props.name}>
      <HugeIcon {...props} />
    </IconMotion>
  );
}

export { isIconName, type IconName } from "./icon-map";
