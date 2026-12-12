import { ChangeDetectionStrategy, Component, ElementRef, HostListener, ViewChild } from '@angular/core';
import { ToolPreferencesService } from '../../services/tool-preferences.service';

type ToolCategory = 'Everyday' | 'World' | 'Creative & Files' | 'Text & Data' | 'Converters' | 'Developer';
type ToolView = 'all' | 'favorites' | 'recent';

interface Service {
  title: string;
  description: string;
  image: string;
  route: string;
  color: string;
  category: ToolCategory;
}

@Component({
    selector: 'app-home',
    templateUrl: './home.component.html',
    styleUrls: ['./home.component.css'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent {
  @ViewChild('toolSearch') toolSearch?: ElementRef<HTMLInputElement>;
  searchTerm = '';
  activeCategory: ToolCategory | 'All' = 'All';
  activeView: ToolView = 'all';
  readonly categories: Array<ToolCategory | 'All'> = [
    'All',
    'Everyday',
    'Converters',
    'Text & Data',
    'Developer',
    'Creative & Files',
    'World',
  ];

  allServices: Service[] = [
    {
      title: 'Age Calculator',
      description: 'Find out the age according to your birth date',
      image: './assets/calculator.png',
      route: 'age-calculator',
      color: '#1cc88a',
      category: 'Everyday',
    },
    {
      title: 'Password & Security Studio',
      description: 'Generate passwords and passphrases and audit credential strength locally',
      image: './assets/toolbox-icon.svg',
      route: 'security-studio',
      color: '#067647',
      category: 'Everyday',
    },
    {
      title: 'Personal Emergency Card',
      description: 'Create a private emergency card with a QR code, print-friendly layout, and encrypted local storage',
      image: './assets/toolbox-icon.svg',
      route: 'emergency-card',
      color: '#c53030',
      category: 'Everyday',
    },
    {
      title: 'Unit Converter',
      description: 'Convert length, mass, temperature, area, volume, speed, time, and data',
      image: './assets/toolbox-icon.svg',
      route: 'unit-converter',
      color: '#087f8c',
      category: 'Converters',
    },
    {
      title: 'Currency Converter',
      description: 'Convert currencies easily with real-time exchange rates from around the world',
      image: './assets/currencyConverter.png',
      route: 'currencyconverter',
      color: '#36b9cc',
      category: 'Converters',
    },
    {
      title: 'Text Diff Studio',
      description: 'Compare text and documents privately with line-by-line differences',
      image: './assets/datamanipulation.jpg',
      route: 'text-diff',
      color: '#7e22ce',
      category: 'Text & Data',
    },
    {
      title: 'Data Manipulator',
      description: 'Perform over 40 different operations, including encoding, decoding, and string transformations',
      image: './assets/datamanipulation.jpg',
      route: 'data-manipulation',
      color: '#5a5c69',
      category: 'Text & Data',
    },
    {
      title: 'Image Studio',
      description: 'Resize, compress, convert, and remove common image metadata locally',
      image: './assets/toolbox-icon.svg',
      route: 'image-studio',
      color: '#087f8c',
      category: 'Creative & Files',
    },
    {
      title: 'Resume LaTeX Studio',
      description: 'Turn plain-text resume details into editable LaTeX and a private, browser-compiled PDF',
      image: './assets/toolbox-icon.svg',
      route: 'resume-latex-studio',
      color: '#3156d3',
      category: 'Creative & Files',
    },
    {
      title: 'QR & Barcode Studio',
      description: 'Generate QR codes and scan codes locally with camera or image upload',
      image: './assets/toolbox-icon.svg',
      route: 'qr-studio',
      color: '#4656d8',
      category: 'Creative & Files',
    },
    {
      title: 'Color Picker',
      description: 'Explore a variety of colors and their RGB formats with our interactive color picker including Gradient Color',
      image: './assets/colorPicker.jpg',
      route: 'colorpicker',
      color: '#e74a3b',
      category: 'Creative & Files',
    },
    {
      title: 'Font Converter',
      description: 'Convert your normal text to amazing fonts for social media and design',
      image: './assets/fontconverter.png',
      route: 'fontconverter',
      color: '#1cc88a',
      category: 'Creative & Files',
    },
    {
      title: 'Country Explorer',
      description: 'Explore country flags, capitals, population, and geography in one place',
      image: './assets/findCapital.png',
      route: 'country-explorer',
      color: '#f6c23e',
      category: 'World',
    },
    {
      title: 'World Clock',
      description: 'Check realtime date and time across different timezones',
      image: './assets/clock.png',
      route: 'worldclock',
      color: '#858796',
      category: 'World',
    },
    {
      title: 'Weather Info',
      description: 'Check current weather conditions and forecasts for any location',
      image: './assets/weather-thumb.svg',
      route: 'weather-service',
      color: '#36b9cc',
      category: 'World',
    },
    {
      title: 'Software Versions & Lifecycle',
      description: 'Explore releases, LTS versions, support dates, and end-of-life timelines',
      image: './assets/toolbox-icon.svg',
      route: 'software-versions',
      color: '#087f8c',
      category: 'Developer',
    },
    {
      title: 'Hash & Checksum Studio',
      description: 'Compute MD5, SHA-1, SHA-256, SHA-3, BLAKE2 and more for text and files locally',
      image: './assets/toolbox-icon.svg',
      route: 'hash-studio',
      color: '#7e22ce',
      category: 'Developer',
    },
    {
      title: 'Encoding Studio',
      description: 'Encode and decode Base64, Base32, Base58, Hex, URL, HTML entities, and JWT tokens',
      image: './assets/toolbox-icon.svg',
      route: 'encoding-studio',
      color: '#4656d8',
      category: 'Developer',
    },
    {
      title: 'Meeting Planner',
      description: 'Find overlapping working hours across timezones and export calendar invites',
      image: './assets/toolbox-icon.svg',
      route: 'meeting-planner',
      color: '#087f8c',
      category: 'World',
    },
  ];

  constructor(readonly preferences: ToolPreferencesService) {}

  get filteredServices(): Service[] {
    const query = this.searchTerm.trim().toLowerCase();
    let services = this.allServices.filter(({ title, description, category }) =>
      !query || `${title} ${description} ${category}`.toLowerCase().includes(query),
    );

    if (this.activeCategory !== 'All') {
      services = services.filter((service) => service.category === this.activeCategory);
    }
    if (this.activeView === 'favorites') {
      const favoriteOrder = this.preferences.favoriteRoutes();
      services = services
        .filter((service) => favoriteOrder.includes(service.route))
        .sort((left, right) => favoriteOrder.indexOf(left.route) - favoriteOrder.indexOf(right.route));
    } else if (this.activeView === 'recent') {
      const recentOrder = this.preferences.recentRoutes();
      services = services
        .filter((service) => recentOrder.includes(service.route))
        .sort((left, right) => recentOrder.indexOf(left.route) - recentOrder.indexOf(right.route));
    }

    return services;
  }

  get favoriteCount(): number {
    return this.preferences.favoriteRoutes().length;
  }

  get recentCount(): number {
    return this.preferences.recentRoutes().length;
  }

  onSearchInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      this.searchTerm = event.target.value;
    }
  }

  clearSearch(): void {
    this.searchTerm = '';
    if (this.toolSearch) {
      this.toolSearch.nativeElement.value = '';
      this.toolSearch.nativeElement.focus();
    }
  }

  toggleFavorite(event: Event, route: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.preferences.toggleFavorite(route);
  }

  clearFilters(): void {
    this.searchTerm = '';
    this.activeCategory = 'All';
    this.activeView = 'all';
    if (this.toolSearch) this.toolSearch.nativeElement.value = '';
  }

  @HostListener('window:keydown', ['$event'])
  handleSearchShortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.toolSearch?.nativeElement.focus();
    } else if (
      event.key === '/' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !(event.target instanceof HTMLInputElement) &&
      !(event.target instanceof HTMLTextAreaElement) &&
      !(event.target instanceof HTMLSelectElement) &&
      !(event.target instanceof HTMLElement && event.target.isContentEditable)
    ) {
      event.preventDefault();
      this.toolSearch?.nativeElement.focus();
    }
  }
}
