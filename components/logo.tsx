import Image from "next/image";
import verticalLogo from "../MATERIALS/logo vertical.png";

export function Logo() {
  return (
    <Image
      src={verticalLogo}
      alt="LogiWise"
      sizes="96px"
      className="block h-auto w-24 dark:rounded-xl dark:bg-white dark:p-1"
    />
  );
}
