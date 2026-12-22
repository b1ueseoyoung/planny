// 물건 그림 한 장. 긴 쪽을 size에 맞추고 비율을 지킨다.
import type { BoxObject } from "@planny/core/month-box";
import { Image, View } from "react-native";
import { OBJECT_IMAGES } from "./object-images";
import { OBJECT_SHAPES } from "./object-shapes";

export interface ObjectImageProps {
  object: BoxObject;
  size: number;
  /** 줄을 맞춰야 하는 목록에서는 정사각형 칸을 쓰고, 혼자 크게 놓을 때는 그림 높이만큼만 차지한다 */
  square?: boolean;
}

export function ObjectImage({ object, size, square = true }: ObjectImageProps) {
  const shape = OBJECT_SHAPES[object];
  const scale = size / Math.max(shape.width, shape.height);
  return (
    <View
      accessible={false}
      style={{ width: size, height: square ? size : undefined, alignItems: "center", justifyContent: "center" }}
    >
      <Image
        source={OBJECT_IMAGES[object].color}
        resizeMode="stretch"
        fadeDuration={0}
        style={{ width: shape.width * scale, height: shape.height * scale }}
      />
    </View>
  );
}
