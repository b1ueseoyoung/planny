// 물건 그림. later는 앞으로 쓸 돈에 쓰는 회색 그림, left는 남는 돈에 쓰는 점선 그림이다.
// 점선 그림은 흰색으로 저장해 두고 tintColor로 색을 입힌다.
import type { BoxObject } from "@planny/core/month-box";
import type { ImageSourcePropType } from "react-native";

export const OBJECT_IMAGES: Record<BoxObject, { color: ImageSourcePropType; later: ImageSourcePropType }> = {
  chicken: {
    color: require("../../assets/objects/chicken.png"),
    later: require("../../assets/objects/chicken-later.png"),
  },
  coffee: {
    color: require("../../assets/objects/coffee.png"),
    later: require("../../assets/objects/coffee-later.png"),
  },
  stew: {
    color: require("../../assets/objects/stew.png"),
    later: require("../../assets/objects/stew-later.png"),
  },
  riceball: {
    color: require("../../assets/objects/riceball.png"),
    later: require("../../assets/objects/riceball-later.png"),
  },
  cake: {
    color: require("../../assets/objects/cake.png"),
    later: require("../../assets/objects/cake-later.png"),
  },
  bus: {
    color: require("../../assets/objects/bus.png"),
    later: require("../../assets/objects/bus-later.png"),
  },
  foodbag: {
    color: require("../../assets/objects/foodbag.png"),
    later: require("../../assets/objects/foodbag-later.png"),
  },
  phone: {
    color: require("../../assets/objects/phone.png"),
    later: require("../../assets/objects/phone-later.png"),
  },
  beer: {
    color: require("../../assets/objects/beer.png"),
    later: require("../../assets/objects/beer-later.png"),
  },
  grocery: {
    color: require("../../assets/objects/grocery.png"),
    later: require("../../assets/objects/grocery-later.png"),
  },
  ticket: {
    color: require("../../assets/objects/ticket.png"),
    later: require("../../assets/objects/ticket-later.png"),
  },
  taxi: {
    color: require("../../assets/objects/taxi.png"),
    later: require("../../assets/objects/taxi-later.png"),
  },
  suitcase: {
    color: require("../../assets/objects/suitcase.png"),
    later: require("../../assets/objects/suitcase-later.png"),
  },
  shoppingbag: {
    color: require("../../assets/objects/shoppingbag.png"),
    later: require("../../assets/objects/shoppingbag-later.png"),
  },
  gift: {
    color: require("../../assets/objects/gift.png"),
    later: require("../../assets/objects/gift-later.png"),
  },
  purse: {
    color: require("../../assets/objects/purse.png"),
    later: require("../../assets/objects/purse-later.png"),
  },
};

export const LEFT_IMAGES: Record<"chicken" | "coffee", ImageSourcePropType> = {
  chicken: require("../../assets/objects/chicken-left.png"),
  coffee: require("../../assets/objects/coffee-left.png"),
};
