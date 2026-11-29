import { Dish } from './Dish';

/** The manager's real photo if there is one, else our drawing. */
export const Picture = ({ item, ...rest }) =>
  item.image_url ? (
    <img className="dish photo" src={item.image_url} alt="" loading="lazy" {...rest} />
  ) : (
    <Dish name={item.name} category={item.category} {...rest} />
  );
