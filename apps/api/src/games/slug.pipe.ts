import { BadRequestException, Injectable, PipeTransform } from "@nestjs/common";

@Injectable()
export class SlugPipe implements PipeTransform<string, string> {
  transform(value: string) {
    if (typeof value !== "string" || !/^[a-z0-9-]{1,80}$/.test(value)) throw new BadRequestException("Invalid slug");
    return value;
  }
}
