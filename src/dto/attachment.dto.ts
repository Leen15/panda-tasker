import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

// Uploads use a binary request body and validated query metadata.
export class UploadAttachmentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  // Control characters are forbidden in download filenames.
  // eslint-disable-next-line no-control-regex
  @Matches(/^[^/\\\x00-\x1f\x7f\uD800-\uDFFF]+$/u)
  name!: string;
  @IsString()
  @MaxLength(160)
  @Matches(/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/)
  mimeType!: string;
}
