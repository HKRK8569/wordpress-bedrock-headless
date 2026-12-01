import { Button } from './ui/button';
import { Input } from './ui/input';

interface Props {
  action: string;
  name?: string;
  defaultValue?: string;
}

export default function SearchBox({ action, name = 'search', defaultValue }: Props) {
  return (
    <form action={action} method="get" role="search" className="flex items-center gap-2">
      <Input
        type="search"
        name={name}
        defaultValue={defaultValue}
        aria-label="記事を検索"
        placeholder="記事を検索"
      />
      <Button type="submit">検索</Button>
    </form>
  );
}
