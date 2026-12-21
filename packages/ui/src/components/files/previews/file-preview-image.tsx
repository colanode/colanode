interface FilePreviewImageProps {
  url: string;
  name: string;
  onError?: () => void;
}

export const FilePreviewImage = ({
  url,
  name,
  onError,
}: FilePreviewImageProps) => {
  return (
    <img
      src={url}
      alt={name}
      onError={onError}
      className="max-h-full max-w-full object-contain"
    />
  );
};
