import { EventDto } from "../interfaces/dto";
import { IEvent } from "../interfaces/entities";

export interface ResolvedEventCoordinates {
  latitude: number;
  longitude: number;
  city?: string;
}

export function fromDtoToEntity(
  eventDto: EventDto,
  coordinates: ResolvedEventCoordinates,
): Partial<IEvent> {
  const {
    start_date,
    end_date,
    title,
    description,
    img,
    location,
    country,
    min_age,
    max_age,
    min_to_pay,
    total_to_pay,
    link_to_pay,
    deadline_to_pay,
    private: _private,
  } = eventDto;

  const eventEntity: Partial<IEvent> = {
    title,
    description,
    location,
    country,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    start_date: new Date(start_date),
    end_date: new Date(end_date),
    private: false,
    deadline_to_pay: deadline_to_pay ? new Date(deadline_to_pay) : new Date(),
  };

  if (coordinates.city) eventEntity.city = coordinates.city;
  if (img) eventEntity.img = img;
  if (min_age !== undefined) eventEntity.min_age = min_age;
  if (max_age !== undefined) eventEntity.max_age = max_age;
  if (min_to_pay !== undefined) eventEntity.min_to_pay = min_to_pay;
  if (total_to_pay !== undefined) eventEntity.total_to_pay = total_to_pay;
  if (link_to_pay) eventEntity.link_to_pay = link_to_pay;
  if (_private !== undefined) eventEntity.private = _private;

  return eventEntity;
}

export function toUpdateEntity(
  eventDto: Partial<EventDto>,
  country: string,
  coordinates: ResolvedEventCoordinates,
): Partial<IEvent> {
  const eventEntity: Partial<IEvent> = {
    country,
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
  };

  if (coordinates.city !== undefined) eventEntity.city = coordinates.city;
  if (eventDto.title !== undefined) eventEntity.title = eventDto.title;
  if (eventDto.description !== undefined) {
    eventEntity.description = eventDto.description;
  }
  if (eventDto.location !== undefined) eventEntity.location = eventDto.location;
  if (eventDto.img !== undefined) eventEntity.img = eventDto.img;
  if (eventDto.start_date !== undefined) {
    eventEntity.start_date = new Date(eventDto.start_date);
  }
  if (eventDto.end_date !== undefined) {
    eventEntity.end_date = new Date(eventDto.end_date);
  }
  if (eventDto.min_age !== undefined) eventEntity.min_age = eventDto.min_age;
  if (eventDto.max_age !== undefined) eventEntity.max_age = eventDto.max_age;
  if (eventDto.min_to_pay !== undefined) {
    eventEntity.min_to_pay = eventDto.min_to_pay;
  }
  if (eventDto.total_to_pay !== undefined) {
    eventEntity.total_to_pay = eventDto.total_to_pay;
  }
  if (eventDto.link_to_pay !== undefined) {
    eventEntity.link_to_pay = eventDto.link_to_pay;
  }
  if (eventDto.deadline_to_pay !== undefined) {
    eventEntity.deadline_to_pay = new Date(eventDto.deadline_to_pay);
  }
  if (eventDto.private !== undefined) eventEntity.private = eventDto.private;

  return eventEntity;
}

export function getEventIds(events: IEvent[]): string[] {
  return events.map((item: IEvent) => item._id);
}
