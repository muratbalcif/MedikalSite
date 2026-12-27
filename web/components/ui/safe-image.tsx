import Image, { type ImageProps } from "next/image";
import { isOptimizableImage } from "@/lib/product-image";

export function SafeImage({
  src,
  alt,
  ...props
}: Omit<ImageProps, "src"> & { src: string }) {
  return (
    <Image src={src} alt={alt} unoptimized={!isOptimizableImage(src)} {...props} />
  );
}
