import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';

import {
  checkWallTime,
  deviceTimeZone,
  formatWallTime,
  parseWallTime,
  utcToWallTime,
  wallTimeToUtc,
  type WallTime,
} from '@/domain/time';
import { AppText } from '@/theme/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing } from '@/theme/tokens';

export type Schedule = { wall: WallTime; timeZone: string } | null;

/** Tomorrow 19:00 in the device timezone. */
function defaultSchedule(): NonNullable<Schedule> {
  const timeZone = deviceTimeZone();
  const tomorrow = utcToWallTime(Date.now() + 24 * 3600 * 1000, timeZone);
  return { wall: { ...tomorrow, hour: 19, minute: 0 }, timeZone };
}

function localHint(schedule: NonNullable<Schedule>): string | null {
  const device = deviceTimeZone();
  if (device === schedule.timeZone) return null;
  const local = utcToWallTime(checkWallTime(schedule.wall, schedule.timeZone).utc, device);
  return `${formatWallTime(local)} local time (${device})`;
}

/** Daylight-saving note for times the clocks skip or repeat (SPECS §7). */
function dstHint(schedule: NonNullable<Schedule>): string | null {
  const check = checkWallTime(schedule.wall, schedule.timeZone);
  if (check.kind === 'ambiguous') {
    return 'This time happens twice because the clocks go back. The post is published at the first one (summer time).';
  }
  return null;
}

/**
 * Optional scheduled date/time (SPECS §5, §7). The time is fixed to the post's own timezone
 * (OQ-6): the pickers show and edit wall time in that zone, wherever the device is.
 */
export function ScheduleField({ value, onChange }: { value: Schedule; onChange: (s: Schedule) => void }) {
  const { colors } = useTheme();
  const instant = value ? new Date(wallTimeToUtc(value.wall, value.timeZone)) : null;
  const setInstant = (date: Date) => {
    if (!value) return;
    onChange({ ...value, wall: utcToWallTime(date, value.timeZone) });
  };

  const openAndroid = (mode: 'date' | 'time') => {
    if (!value || !instant) return;
    DateTimePickerAndroid.open({
      value: instant,
      mode,
      is24Hour: true,
      timeZoneName: value.timeZone,
      onValueChange: (_e, date) => setInstant(date),
    });
  };

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <AppText variant="bodyStrong">Schedule</AppText>
        <Switch
          value={value !== null}
          onValueChange={(on) => onChange(on ? defaultSchedule() : null)}
          accessibilityLabel="Schedule date and time"
        />
      </View>
      {value && instant ? (
        <View style={styles.body}>
          {Platform.OS === 'ios' ? (
            <DateTimePicker
              value={instant}
              mode="datetime"
              display="compact"
              timeZoneName={value.timeZone}
              onValueChange={(_e, date) => setInstant(date)}
              style={styles.iosPicker}
            />
          ) : Platform.OS === 'android' ? (
            <View style={styles.row}>
              <PickerButton label={formatWallTime(value.wall).slice(0, 10)} onPress={() => openAndroid('date')} />
              <PickerButton label={formatWallTime(value.wall).slice(11)} onPress={() => openAndroid('time')} />
            </View>
          ) : (
            <WebWallTimeInput value={value.wall} onChange={(wall) => onChange({ ...value, wall })} />
          )}
          <AppText variant="footnote" color="textSubtle">
            Time zone: {value.timeZone}
          </AppText>
          {dstHint(value) ? (
            <AppText variant="footnote" color="textSubtle">
              {dstHint(value)}
            </AppText>
          ) : null}
          {localHint(value) ? (
            <AppText variant="footnote" color="textSubtle">
              {localHint(value)}
            </AppText>
          ) : null}
        </View>
      ) : (
        <AppText variant="footnote" color="textSubtle">
          No date: the post stays on top of the plan with a "No date" marker.
        </AppText>
      )}
      <View style={[styles.divider, { backgroundColor: colors.borderSubtler }]} />
    </View>
  );
}

function PickerButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.pickerButton, { backgroundColor: colors.backgroundSubtler }]}
    >
      <AppText variant="bodyStrong">{label}</AppText>
    </Pressable>
  );
}

/** Web preview fallback: "YYYY-MM-DD HH:mm". */
function WebWallTimeInput({ value, onChange }: { value: WallTime; onChange: (w: WallTime) => void }) {
  const { colors } = useTheme();
  const [text, setText] = useState(formatWallTime(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setText(formatWallTime(value)), [value]);
  const commit = () => {
    const parsed = parseWallTime(text);
    setInvalid(parsed === null);
    if (parsed) onChange(parsed);
  };
  return (
    <TextInput
      value={text}
      onChangeText={setText}
      onBlur={commit}
      onSubmitEditing={commit}
      placeholder="YYYY-MM-DD HH:mm"
      placeholderTextColor={colors.textSubtle}
      style={[
        styles.webInput,
        { color: colors.text, borderColor: invalid ? colors.notification : colors.borderSubtler },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  container: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  body: { gap: spacing.xs },
  iosPicker: { alignSelf: 'flex-start' },
  pickerButton: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radius.sm },
  webInput: { borderWidth: 1, borderRadius: radius.sm, padding: spacing.sm, fontSize: 14 },
  divider: { height: StyleSheet.hairlineWidth, marginTop: spacing.sm },
});
