import { Component, OnInit, ChangeDetectionStrategy, ChangeDetectorRef, OnDestroy } from '@angular/core';
import { countries } from '../../constants/countries';
import { BreakpointObserver, Breakpoints } from '@angular/cdk/layout';
import { FormControl } from '@angular/forms';

@Component({
    selector: 'app-world-clock',
    templateUrl: './world-clock.component.html',
    styleUrls: ['./world-clock.component.css'],
    changeDetection: ChangeDetectionStrategy.OnPush // Optimize change detection
    ,
    standalone: false
})
export class WorldClockComponent implements OnInit, OnDestroy {
  countries = countries;
  readonly countrySearchControl = new FormControl('', { nonNullable: true });
  selectedCountryCode: string = '';
  errorMessage: string = '';

  hours: number = 0;
  minutes: number = 0;
  seconds: number = 0;
  timezone: string = '';

  isLargeScreen: boolean = false;
  readonly minuteTicks = Array.from({ length: 59 }, (_, index) => index + 1);

  private intervalId: ReturnType<typeof setInterval> | null = null;
  private initialTickId: ReturnType<typeof setTimeout> | null = null;
  private clockDate: Date | null = null;

  get filteredCountries(): typeof countries {
    const query = this.countrySearchControl.value.trim().toLocaleLowerCase();
    return this.countries.filter((country) => country.name.toLocaleLowerCase().includes(query));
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

  }

  ngOnDestroy() {
    this.stopClock();
  }

  onCountryChange() {
    this.countrySearchControl.setValue('');
    if (!this.selectedCountryCode) {
      return;
    }

    this.errorMessage = '';
    this.timezone = this.selectedCountryCode;
    this.updateClockFromTimezone();
    this.startClock();
    this.cdr.markForCheck();
  }

  private updateClockFromTimezone(): void {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: this.timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).formatToParts();
      const value = (type: Intl.DateTimeFormatPartTypes): number =>
        Number(parts.find((part) => part.type === type)?.value);

      this.clockDate = new Date(Date.UTC(value('year'), value('month') - 1, value('day')));
      this.hours = value('hour');
      this.minutes = value('minute');
      this.seconds = value('second');
    } catch {
      this.errorMessage = 'Unable to display time for this location.';
    }
  }

  processTime(datetime: string) {
    const dateTimeParts = datetime.split('T');
    let timeParts = dateTimeParts[1].split(':');

    const [year, month, day] = dateTimeParts[0].split('-').map(Number);
    this.clockDate = new Date(Date.UTC(year, month - 1, day));
    this.hours = parseInt(timeParts[0]);
    this.minutes = parseInt(timeParts[1]);
    this.seconds = parseInt(timeParts[2]);

    this.startClock();
  }

  startClock() {
    this.stopClock();
    const delay = 1000 - new Date().getMilliseconds();
    this.initialTickId = setTimeout(() => {
      this.tickClock();
      this.intervalId = setInterval(() => this.tickClock(), 1000);
    }, delay);
  }

  private stopClock(): void {
    if (this.initialTickId !== null) clearTimeout(this.initialTickId);
    if (this.intervalId !== null) clearInterval(this.intervalId);
    this.initialTickId = null;
    this.intervalId = null;
  }

  private tickClock(): void {
    this.seconds++;
    if (this.seconds === 60) {
      this.seconds = 0;
      this.minutes++;
    }
    if (this.minutes === 60) {
      this.minutes = 0;
      this.hours++;
    }
    if (this.hours === 24) {
      this.hours = 0;
      this.clockDate?.setUTCDate(this.clockDate.getUTCDate() + 1);
    }
    this.cdr.markForCheck();
  }

  getHourRotation(): string {
    return `rotate(${(this.hours % 12) * 30 + this.minutes * 0.5}deg)`;
  }

  getMinuteRotation(): string {
    return `rotate(${this.minutes * 6}deg)`;
  }

  getSecondRotation(): string {
    return `rotate(${this.seconds * 6}deg)`;
  }

  // Format time as HH:MM:SS AM/PM
  getFormattedTime(): string {
    const pad = (num: number) => num < 10 ? `0${num}` : num;
    const hours12 = this.hours % 12 || 12; // Convert to 12-hour format (0 becomes 12)
    const ampm = this.hours < 12 ? 'AM' : 'PM'; // Determine AM/PM
    return `${pad(hours12)}:${pad(this.minutes)}:${pad(this.seconds)} ${ampm}`;
  }
  
  getCurrentDate(): string {
    if (!this.clockDate) {
      return '';
    }

    return this.clockDate.toLocaleDateString('en-US', {
      weekday: 'long', 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric',
      timeZone: 'UTC'
    });
  }

}
