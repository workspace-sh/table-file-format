import * as GLib from "@gtkx/gi/glib";
import * as Gtk from "@gtkx/gi/gtk";
import { GtkCalendar } from "@gtkx/jsx/gtk";
import { useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";

type Props = Omit<ComponentProps<typeof GtkCalendar>, "year" | "month" | "day" | "date" | "ref"> & {
  /** The day it shows; null leaves it where it is (today, at first). */
  shown: Date | null;
  calendar?: RefObject<Gtk.Calendar | null>;
  onDaySelected: (calendar: Gtk.Calendar) => void;
};

/**
 * A calendar showing a day, given to it whole. Set one by one, the year, month
 * and day must each make a date with the two it has already: on the 31st, a
 * month of thirty days doesn't, and GTK keeps the month it had. The day pressed
 * next would then be in the wrong month.
 */
export function DayCalendar({ shown, calendar, onDaySelected, ...rest }: Props) {
  const own = useRef<Gtk.Calendar | null>(null);
  // Following what it's given isn't a day being chosen.
  const following = useRef(false);
  const [year, month, day] = shown ? [shown.getFullYear(), shown.getMonth() + 1, shown.getDate()] : [];
  useLayoutEffect(() => {
    if (year === undefined || month === undefined || day === undefined) return;
    const date = GLib.DateTime.newLocal(year, month, day, 0, 0, 0);
    if (!date) return;
    following.current = true;
    own.current?.selectDay(date);
    following.current = false;
  }, [year, month, day]);
  return (
    <GtkCalendar
      {...rest}
      ref={(w: Gtk.Calendar | null) => {
        own.current = w;
        if (calendar) calendar.current = w;
      }}
      onDaySelected={(c: Gtk.Calendar) => {
        if (!following.current) onDaySelected(c);
      }}
    />
  );
}
