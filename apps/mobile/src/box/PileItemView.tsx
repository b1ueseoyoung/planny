// 상자 안의 물건 하나. 미리 계산한 장면(frames)을 시계(clock) 값에 이어 붙여, 움직임은 모두 네이티브에서 그린다.
import { memo, useEffect, useMemo } from "react";
import { Animated, Easing, Image, StyleSheet, useAnimatedValue } from "react-native";
import { useAppTheme } from "@/theme/ThemeProvider";
import { LEFT_IMAGES, OBJECT_IMAGES } from "./object-images";
import type { PiledItem, PileFrame } from "./pile";

export interface PileItemViewProps {
  item: PiledItem;
  /** 쌓기 시작부터 지난 시간(초) */
  clock: Animated.Value;
  selected: boolean;
  /** 남는 돈 물건이 점선에서 진짜로 바뀐 상태인지 */
  eaten: boolean;
  /** 남는 돈 물건끼리의 순서 (조금씩 늦게 바뀐다) */
  order: number;
  reduceMotion: boolean;
}

/** 점선이 진짜 물건으로 바뀔 때 눌렸다 펴지는 정도 */
const POP = {
  time: [0, 0.16, 0.34, 0.52, 0.7, 0.86, 1],
  x: [0.8, 1.24, 0.88, 1.1, 0.96, 1.02, 1],
  y: [0.8, 0.78, 1.17, 0.92, 1.05, 0.985, 1],
};

export const PileItemView = memo(function PileItemView({
  item,
  clock,
  selected,
  eaten,
  order,
  reduceMotion,
}: PileItemViewProps) {
  const { colors, resolvedTheme } = useAppTheme();
  const pop = useAnimatedValue(0);
  const lift = useAnimatedValue(0);
  const { width, height, kind, object, frames, x, y, angle } = item;

  const transform = useMemo(() => {
    // 움직임을 줄인 기기에서는 시계를 쓰지 않고 멈춘 자리에 바로 그린다
    if (reduceMotion) {
      return [{ translateX: x - width / 2 }, { translateY: y - height / 2 }, { rotate: `${angle.toFixed(4)}rad` }];
    }
    const time = frames.map((f) => f.t);
    const track = (pick: (f: PileFrame) => number) =>
      clock.interpolate({ inputRange: time, outputRange: frames.map(pick), extrapolate: "clamp" });
    // 눌려도 바닥에 닿은 쪽은 그대로 있게, 납작해진 만큼 아래로 내린다
    return [
      { translateX: track((f) => f.x - width / 2) },
      { translateY: track((f) => f.y - height / 2 + height * f.squash * 0.5) },
      { scaleX: track((f) => 1 + f.squash * 0.75) },
      { scaleY: track((f) => 1 - f.squash) },
      {
        rotate: clock.interpolate({
          inputRange: time,
          outputRange: frames.map((f) => `${f.angle.toFixed(4)}rad`),
          extrapolate: "clamp",
        }),
      },
    ];
  }, [angle, clock, frames, height, reduceMotion, width, x, y]);

  useEffect(() => {
    if (kind !== "left" || reduceMotion) return;
    const animation = Animated.timing(pop, {
      toValue: eaten ? 1 : 0,
      duration: eaten ? 850 : 280,
      delay: eaten ? order * 110 : 0,
      easing: eaten ? Easing.linear : Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [eaten, kind, order, pop, reduceMotion]);

  useEffect(() => {
    if (reduceMotion) return;
    const animation = Animated.spring(lift, {
      toValue: selected ? 1 : 0,
      friction: 5,
      tension: 160,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [lift, reduceMotion, selected]);

  const liftScale = lift.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const scale = reduceMotion ? (selected ? 1.12 : 1) : liftScale;
  const box = { width, height };

  if (kind === "left") {
    const image = object === "coffee" ? "coffee" : "chicken";
    const outline = pop.interpolate({ inputRange: [0, 0.07, 0.2, 1], outputRange: [1, 1, 0, 0] });
    const real = pop.interpolate({ inputRange: [0, 0.16, 1], outputRange: [0, 1, 1] });
    return (
      <Animated.View style={[styles.item, box, { transform }]}>
        <Animated.Image
          source={LEFT_IMAGES[image]}
          resizeMode="stretch"
          tintColor={selected ? colors.ink : colors.primary}
          style={[
            styles.layer,
            box,
            { opacity: reduceMotion ? Number(!eaten) : outline, transform: [{ scale }] },
          ]}
        />
        <Animated.Image
          source={OBJECT_IMAGES[image].color}
          resizeMode="stretch"
          style={[
            styles.layer,
            box,
            {
              opacity: reduceMotion ? Number(eaten) : real,
              transform: reduceMotion
                ? [{ scale }]
                : [
                    { scaleX: pop.interpolate({ inputRange: POP.time, outputRange: POP.x }) },
                    { scaleY: pop.interpolate({ inputRange: POP.time, outputRange: POP.y }) },
                    { scale },
                  ],
            },
          ]}
        />
      </Animated.View>
    );
  }

  const later = kind !== "spent" && !selected;
  return (
    <Animated.View style={[styles.item, box, { transform }]}>
      <Animated.View style={[box, { transform: [{ scale }] }]}>
        <Image
          source={later ? OBJECT_IMAGES[object].later : OBJECT_IMAGES[object].color}
          resizeMode="stretch"
          fadeDuration={0}
          style={[box, later && { opacity: resolvedTheme === "dark" ? 0.2 : 0.26 }]}
        />
      </Animated.View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  item: { position: "absolute", left: 0, top: 0 },
  layer: { position: "absolute", left: 0, top: 0 },
});
