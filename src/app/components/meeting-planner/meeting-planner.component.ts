import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { countries } from '../../constants/countries';
import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { FormControl } from '@angular/forms';
import { MatDatepickerInputEvent } from '@angular/material/datepicker';

interface TimezoneLocation {
  name: string;
  timezone: string;
  offset: number; // minutes from UTC
  currentTime: Date;
  flag: string;
}

interface TimeSlot {
  hour: number;
  minute: number;
  label: string;
  isWorkingHours: Map<string, boolean>;
  isCurrentHour: boolean;
}

@Component({
  selector: 'app-meeting-planner',
  templateUrl: './meeting-planner.component.html',
  styleUrls: ['./meeting-planner.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class MeetingPlannerComponent implements OnInit, OnDestroy {
  readonly allTimezones = countries;
  readonly searchControl = new FormControl('', { nonNullable: true });
  selectedTimezones: string[] = [];
  meetingDate = new Date();
  meetingDuration = 60; // minutes
  workingHoursStart = 9;
  workingHoursEnd = 17;

  timeSlots: TimeSlot[] = [];
  isLargeScreen = false;
  private intervalId: ReturnType<typeof setInterval> | null = null;

  get filteredTimezones() {
    const query = this.searchControl.value.trim().toLocaleLowerCase();
    return this.allTimezones.filter(c =>
      c.name.toLocaleLowerCase().includes(query) &&
      !this.selectedTimezones.includes(c.code)
    );
  }

  get selectedLocations(): TimezoneLocation[] {
    return this.selectedTimezones.map(tz => this.getLocationInfo(tz));
  }

  get hasOverlap(): boolean {
    return this.timeSlots.some(slot =>
      this.selectedLocations.every(loc => slot.isWorkingHours.get(loc.timezone) === true)
    );
  }

  get overlapSlots(): TimeSlot[] {
    return this.timeSlots.filter(slot =>
      this.selectedLocations.every(loc => slot.isWorkingHours.get(loc.timezone) === true)
    );
  }

  constructor(
    private breakpointObserver: BreakpointObserver,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit() {
    this.breakpointObserver.observe([Breakpoints.Large, Breakpoints.XLarge])
      .subscribe(result => {
        this.isLargeScreen = result.matches;
      });

    this.updateMeetingDate();
    this.generateTimeSlots();
    this.startClock();
  }

  ngOnDestroy() {
    this.stopClock();
  }

  addTimezone(timezone: string) {
    if (!this.selectedTimezones.includes(timezone) && this.selectedTimezones.length < 8) {
      this.selectedTimezones.push(timezone);
      this.searchControl.setValue('');
      this.generateTimeSlots();
      this.cdr.markForCheck();
    }
  }

  removeTimezone(timezone: string) {
    this.selectedTimezones = this.selectedTimezones.filter(tz => tz !== timezone);
    this.generateTimeSlots();
    this.cdr.markForCheck();
  }

  onDateChange(event: MatDatepickerInputEvent<Date>) {
    this.meetingDate = event.value || new Date();
    this.updateMeetingDate();
    this.generateTimeSlots();
    this.cdr.markForCheck();
  }

  onDurationChange() {
    this.generateTimeSlots();
    this.cdr.markForCheck();
  }

  onWorkingHoursChange() {
    this.generateTimeSlots();
    this.cdr.markForCheck();
  }

  private updateMeetingDate() {
    // Keep the date but reset time to midnight for consistent comparison
    this.meetingDate = new Date(this.meetingDate);
    this.meetingDate.setHours(0, 0, 0, 0);
  }

  private getLocationInfo(timezone: string): TimezoneLocation {
    const country = this.allTimezones.find(c => c.code === timezone);
    const now = new Date();
    const offset = this.getTimezoneOffset(timezone, now);
    const currentTime = new Date(now.getTime() + offset * 60000);

    return {
      name: country?.name || timezone,
      timezone,
      offset,
      currentTime,
      flag: country ? `flag-icon flag-icon-${country.code.toLowerCase()}` : ''
    };
  }

  private getTimezoneOffset(timezone: string, date: Date): number {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23'
      }).formatToParts(date);

      const value = (type: string): number =>
        Number(parts.find(p => p.type === type)?.value);

      const localDate = new Date(Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second')));
      const utcDate = new Date(date.toISOString());
      return (localDate.getTime() - utcDate.getTime()) / 60000;
    } catch {
      return 0;
    }
  }

  private generateTimeSlots() {
    this.timeSlots = [];
    const now = new Date();

    // Generate 24 hours of slots
    for (let hour = 0; hour < 24; hour++) {
      for (let minute = 0; minute < 60; minute += 30) {
        const slotDate = new Date(this.meetingDate);
        slotDate.setUTCHours(hour, minute, 0, 0);

        const isWorkingHours = new Map<string, boolean>();
        let allWorking = true;

        for (const loc of this.selectedLocations) {
          const localTime = new Date(slotDate.getTime() + loc.offset * 60000);
          const localHour = localTime.getUTCHours();
          const isWorking = localHour >= this.workingHoursStart && localHour < this.workingHoursEnd;
          isWorkingHours.set(loc.timezone, isWorking);
          if (!isWorking) allWorking = false;
        }

        const isCurrentHour = this.selectedLocations.some(loc => {
          const localNow = new Date(now.getTime() + loc.offset * 60000);
          return localNow.getUTCHours() === hour && Math.abs(localNow.getUTCMinutes() - minute) < 30;
        });

        this.timeSlots.push({
          hour,
          minute,
          label: `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`,
          isWorkingHours,
          isCurrentHour
        });
      }
    }
  }

  private startClock() {
    this.stopClock();
    const delay = 1000 - new Date().getMilliseconds();
    setTimeout(() => {
      this.tickClock();
      this.intervalId = setInterval(() => this.tickClock(), 1000);
    }, delay);
  }

  private stopClock() {
    if (this.intervalId) clearInterval(this.intervalId);
    this.intervalId = null;
  }

  private tickClock() {
    this.updateCurrentTimes();
    this.generateTimeSlots();
    this.cdr.markForCheck();
  }

  private updateCurrentTimes() {
    const now = new Date();
    // Current times are computed in getLocationInfo getter
  }

  formatTimeForLocation(slot: TimeSlot, timezone: string): string {
    const slotDate = new Date(this.meetingDate);
    slotDate.setUTCHours(slot.hour, slot.minute, 0, 0);
    const offset = this.getTimezoneOffset(timezone, slotDate);
    const localTime = new Date(slotDate.getTime() + offset * 60000);
    return `${localTime.getUTCHours().toString().padStart(2, '0')}:${localTime.getUTCMinutes().toString().padStart(2, '0')}`;
  }

  formatDateForLocation(timezone: string): string {
    const slotDate = new Date(this.meetingDate);
    const offset = this.getTimezoneOffset(timezone, slotDate);
    const localTime = new Date(slotDate.getTime() + offset * 60000);
    return localTime.toLocaleDateString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'
    });
  }

  getDayLabel(timezone: string): string {
    const slotDate = new Date(this.meetingDate);
    const offset = this.getTimezoneOffset(timezone, slotDate);
    const localTime = new Date(slotDate.getTime() + offset * 60000);
    const today = new Date();
    const diffDays = Math.floor((localTime.getTime() - today.getTime()) / 86400000);
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Tomorrow';
    if (diffDays === -1) return 'Yesterday';
    return localTime.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  }

  exportICS() {
    if (this.selectedTimezones.length === 0) return;

    // Find the first overlapping slot or use current time
    let startSlot = this.overlapSlots[0];
    if (!startSlot) {
      startSlot = this.timeSlots.find(s => s.isCurrentHour) || this.timeSlots[18]; // Default to 18:00 UTC
    }

    const startDate = new Date(this.meetingDate);
    startDate.setUTCHours(startSlot.hour, startSlot.minute, 0, 0);
    const endDate = new Date(startDate.getTime() + this.meetingDuration * 60000);

    const formatICSDate = (date: Date) => {
      return date.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    };

    const locations = this.selectedLocations.map(loc => `${loc.name} (${loc.timezone})`).join(', ');

    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Toolbox//Meeting Planner//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      `UID:${Date.now()}-${Math.random().toString(36).substr(2, 9)}@toolbox`,
      `DTSTAMP:${formatICSDate(new Date())}`,
      `DTSTART:${formatICSDate(startDate)}`,
      `DTEND:${formatICSDate(endDate)}`,
      `SUMMARY:Scheduled Meeting`,
      `DESCRIPTION:Meeting scheduled via Toolbox Meeting Planner\nParticipants: ${locations}\nDuration: ${this.meetingDuration} minutes`,
      'STATUS:CONFIRMED',
      'TRANSP:OPAQUE',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meeting-${startDate.toISOString().split('T')[0]}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  }

  copyMeetingDetails() {
    if (this.selectedTimezones.length === 0) return;

    const lines = [
      'Meeting Details',
      '===============',
      `Date: ${this.meetingDate.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`,
      `Duration: ${this.meetingDuration} minutes`,
      `Working Hours: ${this.workingHoursStart}:00 - ${this.workingHoursEnd}:00 local time`,
      '',
      'Times by Location:',
    ];

    for (const loc of this.selectedLocations) {
      const offset = this.getTimezoneOffset(loc.timezone, this.meetingDate);
      const localDate = new Date(this.meetingDate.getTime() + offset * 60000);
      lines.push(`  ${loc.name} (${loc.timezone}): ${localDate.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })} ${this.getDayLabel(loc.timezone)}`);
    }

    if (this.hasOverlap) {
      lines.push('', '✅ Overlapping working hours found!');
      for (const slot of this.overlapSlots.slice(0, 3)) {
        lines.push(`  ${slot.label} UTC → ${this.selectedLocations.map(loc => this.formatTimeForLocation(slot, loc.timezone)).join(' / ')}`);
      }
    } else {
      lines.push('', '⚠️ No overlapping working hours for selected locations');
    }

    navigator.clipboard.writeText(lines.join('\n'));
  }

  getSlotClass(slot: TimeSlot, timezone: string): string {
    const isWorking = slot.isWorkingHours.get(timezone);
    const classes = ['time-slot'];
    if (isWorking) classes.push('working');
    else classes.push('non-working');
    if (slot.isCurrentHour) classes.push('current');
    if (this.overlapSlots.includes(slot)) classes.push('overlap');
    return classes.join(' ');
  }
}