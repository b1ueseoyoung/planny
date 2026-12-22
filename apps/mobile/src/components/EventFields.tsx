// 일정의 제목, 날짜, 장소, 종류와 예상 항목을 고치는 칸. 일정 추가와 일정 상세가 함께 쓴다.
import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL, EVENT_TYPE_LABEL } from "@planny/core/categories";
import { formatWon } from "@planny/core/format";
import { objectForSpend } from "@planny/core/month-box";
import {
  CATEGORIES,
  EVENT_TYPES,
  type Category,
  type EventType,
  type ISODate,
  type PredictedItem,
} from "@planny/core/types";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ObjectImage } from "@/box/ObjectImage";
import { AppText } from "@/components/AppText";
import { Chip, Field, Input } from "@/components/form";
import { useAppTheme } from "@/theme/ThemeProvider";

const MAX_AMOUNT = 100_000_000;

export interface EventDraft {
  title: string;
  startDate: ISODate;
  endDate: ISODate;
  eventType: EventType;
  location: string;
  items: PredictedItem[];
}

/** 저장하기 전에 빈 항목을 빼고 길이와 금액을 받아 주는 범위에 맞춘다 */
export function cleanDraft(draft: EventDraft): Omit<EventDraft, "location"> & { location: string | null } {
  return {
    ...draft,
    title: draft.title.trim().slice(0, 200),
    location: draft.location.trim().slice(0, 100) || null,
    items: draft.items
      .filter((item) => item.label.trim().length > 0)
      .map((item) => ({
        category: item.category,
        label: item.label.trim().slice(0, 60),
        amount: Math.max(0, Math.min(Math.round(item.amount), MAX_AMOUNT)),
      })),
  };
}

export interface EventFieldsProps {
  draft: EventDraft;
  onChange: (patch: Partial<EventDraft>) => void;
}

export function EventInfoFields({ draft, onChange }: EventFieldsProps) {
  return (
    <>
      <Field label="제목">
        <Input value={draft.title} onChangeText={(title) => onChange({ title })} />
      </Field>

      <View style={styles.row}>
        <Field label="시작하는 날" style={styles.flex}>
          <Input
            value={draft.startDate}
            onChangeText={(startDate) => onChange({ startDate })}
            autoCapitalize="none"
          />
        </Field>
        <Field label="끝나는 날" style={styles.flex}>
          <Input value={draft.endDate} onChangeText={(endDate) => onChange({ endDate })} autoCapitalize="none" />
        </Field>
      </View>

      <Field label="장소 (선택)">
        <Input
          value={draft.location}
          onChangeText={(location) => onChange({ location })}
          placeholder="예: 성수동"
        />
      </Field>

      <Field label="일정 종류">
        <View style={styles.chips}>
          {EVENT_TYPES.map((type) => (
            <Chip
              key={type}
              label={EVENT_TYPE_LABEL[type]}
              active={draft.eventType === type}
              onPress={() => onChange({ eventType: type })}
            />
          ))}
        </View>
      </Field>
    </>
  );
}

export function EventItemFields({ draft, onChange }: EventFieldsProps) {
  const { items } = draft;
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  return (
    <>
      <View style={styles.itemsTitle}>
        <AppText weight="medium" size={14} tone="ink-2">
          예상 항목, 모두 {formatWon(total)}
        </AppText>
        <Pressable
          onPress={() => onChange({ items: [...items, { category: "meal", label: "새 항목", amount: 0 }] })}
          hitSlop={10}
          accessibilityRole="button"
        >
          <AppText weight="bold" size={15} tone="primary">
            항목 더하기
          </AppText>
        </Pressable>
      </View>

      {items.map((item, idx) => (
        <PredictedItemFields
          key={idx}
          item={item}
          onChange={(patch) => onChange({ items: items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) })}
          onRemove={() => onChange({ items: items.filter((_, i) => i !== idx) })}
        />
      ))}
    </>
  );
}

function PredictedItemFields({
  item,
  onChange,
  onRemove,
}: {
  item: PredictedItem;
  onChange: (patch: Partial<PredictedItem>) => void;
  onRemove: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.itemBox, { backgroundColor: colors["surface-2"] }]}>
      <View style={styles.itemRow}>
        <ObjectImage object={objectForSpend(item.category, item.label)} size={40} />
        <Input raised value={item.label} onChangeText={(label) => onChange({ label })} style={styles.itemLabel} />
        <Input
          raised
          value={String(item.amount)}
          onChangeText={(v) => onChange({ amount: Number(v.replace(/[^0-9]/g, "")) || 0 })}
          keyboardType="number-pad"
          accessibilityLabel={`${item.label} 금액`}
          style={styles.itemAmount}
        />
        <Pressable onPress={onRemove} hitSlop={10} accessibilityRole="button" accessibilityLabel={`${item.label} 빼기`}>
          <Ionicons name="close" size={20} color={colors["ink-2"]} />
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.itemChips}>
        {CATEGORIES.map((category: Category) => (
          <Chip
            key={category}
            raised
            label={CATEGORY_LABEL[category]}
            active={item.category === category}
            onPress={() => onChange({ category })}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", gap: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  itemsTitle: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 6 },
  itemBox: { borderRadius: 10, paddingVertical: 12, gap: 10 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  itemLabel: { flex: 1.2 },
  itemAmount: { flex: 1, textAlign: "right" },
  itemChips: { gap: 6, paddingHorizontal: 12 },
});
